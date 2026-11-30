/*
 * Self-test steps for the 0.14.0 to 0.19.0 features, and what the 0.20.0 steps left out: planner clicks and keys,
 * bar buttons, card buttons and windows. Called by selftest.mjs.
 * The bar and the planner on screen are driven as a person drives them, and results are read from the documents,
 * so a pre-release dry run (installed bar, this build's card handlers) checks the same end states.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { press, cardButton, dialog } from "./selftest-ui.mjs";
import { remainingFor, speeds, ledger, extraMoveOf, origin, turnKey, updateLedger } from "./tokens.mjs";
import { executePlan, resolvePause, running } from "./execute.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { getProposal } from "./proposals.mjs";
import { isDisengaged, setDisengaged } from "./disengage.mjs";
import { reactionUsed } from "./reaction.mjs";
import { getOverride } from "./override.mjs";
import { clearEffects } from "./blocks.mjs";
import { endHiding, hideOn, isHidden, setHidden } from "./hide.mjs";
import { guardiansOf, isHalted, liftHalt, onStrikeMessage, polearmHolders } from "./strikes.mjs";
import { forcedMove } from "./forced.mjs";
import { jumpingOn, limitFor } from "./jump.mjs";
import { pricePlan } from "./pricing.mjs";
import { onTeleported, teleportOn } from "./teleport.mjs";
import { featureMovesOn, onDashMessage } from "./spells.mjs";
import { readyOf } from "./extra.mjs";
import { setCompanion } from "./companions.mjs";
import { companionsOn } from "./companion-core.mjs";
import { controlOf, doMount, mountOf, mountsOn, onInfluenceMessage, onMountMessage, setAccepts, unlink } from "./mounts.mjs";
import { answeredChains, onWallAsk, setAnswer, wallCrossingOn } from "./walls.mjs";
import { sideOf } from "./walls-core.mjs";
import { grappleOn } from "./grapple.mjs";

const BAR = "#flight-plan-panel";
const pause = (ms = 200) => new Promise(r => setTimeout(r, ms));

export async function moreUiSteps(t, h) {
  const { ft, gt, fighter, goblin, combat, fresh, view, feat, SQ, east, turnOf, place, run } = h;
  const scene = ft.parent;
  const until = (fn, message) => t.waitFor(fn, { timeout: 10000, message: typeof message === "function" ? "condition" : message })
    .catch(err => { throw new Error(typeof message === "function" ? `${err.message}; ${message()}` : err.message); });
  const where = d => `${d.name} at ${d._source.x / SQ},${d._source.y / SQ} up ${d._source.elevation}, ${remainingFor(d, ["walk"])} ft left`;
  const messages = () => game.messages.contents;
  const ids = () => new Set(messages().map(m => m.id));
  /** A card posted after `before`, of this kind. */
  const newCard = (before, kind, test = () => true) => until(() => messages().findLast(m => !before.has(m.id)
    && m.getFlag(MODULE_ID, "kind") === kind && test(m)), `new "${kind}" card; new kinds: ${[...new Set(messages().filter(m => !before.has(m.id)).map(m => m.getFlag(MODULE_ID, "kind") ?? "other"))].join(", ") || "none"}`);
  const wallAt = (x1, y1, x2, y2) => scene.createEmbeddedDocuments("Wall", [{ c: [x1 * SQ, y1 * SQ, x2 * SQ, y2 * SQ] }]).then(([w]) => w);
  const effectOn = (actor, data) => actor.createEmbeddedDocuments("ActiveEffect", [data]).then(([e]) => e);
  const dropEffects = async (actor, test) => {
    const found = Array.from(actor.effects).filter(test).map(e => e.id);
    if (found.length) await actor.deleteEmbeddedDocuments("ActiveEffect", found).catch(() => { /* already gone */ });
  };
  /** Use an activity of one of several items made at once. Found by name: the order returned varied between runs. */
  const useActivity = (made, name, id) => {
    const activity = fighter.items.find(i => i.name === name && i.system.activities?.get(id))?.system.activities.get(id);
    t.ok(activity, `no activity ${id} on "${name}"; made: ${made.map(i => `${i?.name} [${Array.from(i?.system?.activities ?? [], x => x.id).join(" ")}]`).join(", ")}`);
    return activity.use({ subsequentActions: false, consume: false }, { configure: false });
  };

  const untarget = () => { for (const o of Array.from(game.user.targets)) o.setTarget(false, { releaseOthers: false }); };
  const unplan = async () => { for (const planId of running.keys()) resolvePause(planId, "stop"); };

  /** The GM's bar is about the selected token. */
  const select = async token => {
    view();
    canvas.tokens.activate();
    canvas.tokens.releaseAll();
    token.object.control({ releaseOthers: true });
    await pause();
  };

  /* ---- The map: clicks and keys as the planner hears them. ---- */

  const clientOf = (col, row) => canvas.clientCoordinatesFromCanvas({ x: (col + 0.5) * SQ, y: (row + 0.5) * SQ });
  const clickMap = async (col, row, button = 0) => {
    const at = clientOf(col, row);
    const data = { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button, pointerId: 1, pointerType: "mouse", isPrimary: true };
    canvas.app.view.dispatchEvent(new PointerEvent("pointerdown", data));
    canvas.app.view.dispatchEvent(new PointerEvent("pointerup", data));
    await pause(100);
  };
  const key = async name => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
    await pause(100);
  };
  const shiftWheel = async deltaY => {
    canvas.app.view.dispatchEvent(new WheelEvent("wheel", { deltaY, shiftKey: true, bubbles: true, cancelable: true }));
    await pause(100);
  };
  const statusText = () => document.querySelector(`${BAR} .fp-status`)?.textContent ?? "";
  const picker = () => document.querySelector(`${BAR} select[data-fp=action]`);
  const pick = async value => {
    const el = await until(picker, "movement picker on the bar");
    el.value = value;
    t.equal(el.value, value, `picker has no "${value}": ${[...el.options].map(o => o.value).join(", ")}`);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
  };
  /** The GM's planner writes a suggestion for a player's token, else the plan. */
  const saved = () => (getProposal(ft) ?? getPlan(ft))?.legs ?? [];
  const wipePlans = async () => {
    await savePlan(ft, []);
    if (ft.getFlag(MODULE_ID, "proposal")) await ft.unsetFlag(MODULE_ID, "proposal");
  };
  const plan = async (token = ft) => {
    await select(token);
    await press(t, "plan");
    await until(() => document.querySelector(`${BAR} [data-fp=done]`), "planner open (Done on the bar)");
  };
  const closePlanner = async () => {
    if (document.querySelector(`${BAR} [data-fp=done]`)) await key("Escape");
    await pause();
  };

  /** Each step starts on the fighter's turn with no leftovers. */
  const step = (name, fn, { on = true } = {}) => t.step(name, async () => {
    if (!on) return;
    await closePlanner();
    untarget();
    await fresh();
    await place(gt, 12, 8);
    await clearEffects(ft);
    await clearEffects(gt);
    await wipePlans();
    await select(ft);
    try { await fn(); }
    finally {
      await closePlanner();
      await unplan();
      untarget();
      await wipePlans();
      t.fixDice(0.53);
    }
  });
  const bar = game.settings.get(MODULE_ID, "enabled");
  const barStep = (name, fn, options = {}) => step(name, fn, { ...options, on: bar && (options.on ?? true) });

  // Somebody on the fighter's side, out of the way until a step needs it.
  const allyActor = await t.actor({
    name: "Test Ally", type: "npc",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 9, max: 9 }, ac: { calc: "flat", flat: 5 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
  });
  const at = await t.token(allyActor, { x: 13 * SQ, y: 0 });
  const parkAlly = () => place(at, 13, 0);

  /* ---- Planner: clicks and keys ---- */

  await barStep("Planner: map clicks add points, right-click and Backspace remove, Enter saves", async () => {
    await plan();
    await clickMap(3, 5);
    await clickMap(5, 5);
    await clickMap(6, 5);
    await clickMap(6, 5, 2);
    await clickMap(5, 7);
    await key("Backspace");
    await key("Enter");
    await until(() => saved()[0]?.waypoints.length === 2, () => `2 points saved, got ${JSON.stringify(saved())}`);
    t.equal(saved()[0].waypoints[1].x, 5 * SQ, "second point at column 5");
  });

  await barStep("Planner: [ ] and Shift+wheel set the height, Escape saves", async () => {
    await plan();
    await key("]");
    await until(() => /Next point: 5 ft up/.test(statusText()), () => `5 ft up after ], bar says "${statusText()}"`);
    await key("[");
    await until(() => /Next point: 0 ft up/.test(statusText()), () => `0 ft after [, bar says "${statusText()}"`);
    await shiftWheel(-100);
    await until(() => /Next point: 5 ft up/.test(statusText()), () => `5 ft up after Shift+wheel, bar says "${statusText()}"`);
    await clickMap(2, 5);
    await key("Escape");
    await until(() => saved()[0]?.waypoints[0]?.elevation === 5, () => `point 5 ft up, got ${JSON.stringify(saved())}`);
  });

  await barStep("Planner: New leg, and a hidden creature is told who would see it", async () => {
    await place(gt, 8, 5);
    await setHidden(ft, 16);
    try {
      await plan();
      await clickMap(3, 5);
      await pause();
      const texts = [];
      const walk = node => { if (typeof node.text === "string") texts.push(node.text); (node.children ?? []).forEach(walk); };
      walk(canvas.interface);
      t.ok(texts.some(s => s.includes("in sight of Test Goblin")), `map labels: ${texts.filter(s => s.includes("ft")).join(" / ")}`);
      await press(t, "leg");
      await clickMap(4, 5);
      await press(t, "done");
      await until(() => saved().length === 2, () => `two legs, got ${saved().length}`);
    } finally { await endHiding(ft, "self-test"); }
  }, { on: hideOn() });

  await barStep("Planner: the picker sets a High Jump and ] adds 1 ft", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    try {
      await plan();
      await pick("highjump");
      await until(() => /High Jump: 6 ft/.test(statusText()), () => `limits on the bar: "${statusText()}"`);
      await key("]");
      await until(() => /Next point: 4 ft up/.test(statusText()), () => `standing 3 ft plus 1: "${statusText()}"`);
      await clickMap(2, 5);
      await press(t, "done");
      await until(() => saved()[0]?.waypoints[0]?.fpJump === "high", () => JSON.stringify(saved()));
    } finally { await fighter.update({ "system.abilities.str.value": str }); }
  }, { on: jumpingOn() });

  await barStep("Planner: the picker plans a teleport with a map click", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    try {
      await plan();
      await pick("tp:clouds-jaunt");
      await clickMap(5, 5);
      await press(t, "done");
      await until(() => saved()[0]?.waypoints[0]?.fpTeleport?.id === "clouds-jaunt", () => JSON.stringify(saved()));
      t.equal(saved()[0].waypoints[0].action, "blink", "a blink point");
    } finally { await jaunt.delete(); }
  }, { on: teleportOn() });

  await step("GM drag of a hidden creature into sight: In sight card, Found ends hiding", async () => {
    await place(ft, 2, 2);
    await place(gt, 8, 2);
    const wall = await wallAt(5, 0, 5, 5);
    try {
      await setHidden(ft, 16);
      const before = ids();
      view();
      await ft.move([{ x: 2 * SQ, y: 7 * SQ, action: "walk" }]);
      const card = await newCard(before, "spot");
      await cardButton(t, card, "fp-spot-found");
      await until(() => !isHidden(ft), "found");
    } finally {
      await wall.delete();
      await endHiding(ft, "self-test");
    }
  }, { on: hideOn() });

  await step("A Verbal spell ends hiding, and Keep hidden restores it", async () => {
    const [word] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Test Word", type: "spell",
      system: { properties: ["vocal"], activities: { fptestverbal0001: { _id: "fptestverbal0001", type: "utility", activation: { type: "action" } } } }
    }]);
    try {
      await setHidden(ft, 16);
      const before = ids();
      await word.system.activities.get("fptestverbal0001").use({ subsequentActions: false, consume: false }, { configure: false });
      const card = await newCard(before, "hideend");
      await until(() => !isHidden(ft), "no longer hidden");
      await cardButton(t, card, "fp-hide-keep");
      await until(() => isHidden(ft), "hidden again");
    } finally {
      await endHiding(ft, "self-test");
      await word.delete();
    }
  }, { on: hideOn() });

  await step("Skulker: a missed attack keeps hiding; without the feat it ends", async () => {
    await place(gt, 2, 6);
    const ac = goblin.system.attributes.ac.flat;
    await goblin.update({ "system.attributes.ac": { calc: "flat", flat: 30 } });
    const skulker = await feat(fighter, "Skulker");
    const [spear] = await t.items(fighter, "dnd5e.equipment24", ["Spear"]);
    const miss = async () => {
      t.target(gt);
      await spear.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
    };
    try {
      await setHidden(ft, 16);
      await miss();
      await pause(1500);
      t.ok(isHidden(ft), "still hidden after the miss");
      await skulker.delete();
      await miss();
      await until(() => !isHidden(ft), "hiding ended without Skulker");
    } finally {
      await endHiding(ft, "self-test");
      if (fighter.items.get(skulker.id)) await skulker.delete();
      await spear.delete();
      await goblin.update({ "system.attributes.ac": { calc: "flat", flat: ac ?? 12 } });
    }
  }, { on: hideOn() });

  await step("Nimble Escape card: Hide posts the goblin's Hide card", async () => {
    const [item] = await goblin.createEmbeddedDocuments("Item", [{
      name: "Nimble Escape", type: "feat",
      system: { activities: { fptestnimble0001: { _id: "fptestnimble0001", type: "utility", activation: { type: "bonus" } } } }
    }]);
    try {
      const before = ids();
      await item.system.activities.get("fptestnimble0001").use({ subsequentActions: false, consume: false }, { configure: false });
      const nimble = await newCard(before, "nimble", m => m.getFlag(MODULE_ID, "tokenUuid") === gt.uuid);
      const middle = ids();
      await cardButton(t, nimble, "fp-hide");
      const hide = await newCard(middle, "hide", m => m.getFlag(MODULE_ID, "tokenUuid") === gt.uuid);
      await cardButton(t, hide, "fp-hide-no");
      await until(() => hide.content.includes("GM: can"), "card says the GM refused");
    } finally { await item.delete(); }
  }, { on: hideOn() });

  await step("NPC leaving reach unseen: no attack offered, Allow anyway grants it", async () => {
    await place(gt, 2, 6);
    await fighter.toggleStatusEffect("blinded", { active: true });
    try {
      const before = ids();
      view();
      await gt.move([{ x: 6 * SQ, y: 6 * SQ, action: "walk" }]);
      const card = await newCard(before, "npcoa", m => m.getFlag(MODULE_ID, "npc") === gt.uuid);
      t.ok(card.content.includes("Allow anyway: grant to Test Fighter"), `card: ${card.content}`);
      await cardButton(t, card, "fp-grant");
      await until(() => reactionUsed(ft), "fighter's Reaction used");
    } finally { await fighter.toggleStatusEffect("blinded", { active: false }); }
  }, { on: hideOn() });

  await step("Sentinel cards: Hit: Halt, Move it back, Allow anyway", async () => {
    await place(gt, 2, 6);
    const sentinel = await feat(fighter, "Sentinel");
    try {
      let before = ids();
      view();
      await gt.move([{ x: 6 * SQ, y: 6 * SQ, action: "walk" }]);
      const card = await newCard(before, "npcoa", m => m.getFlag(MODULE_ID, "npc") === gt.uuid);
      await cardButton(t, card, "fp-grant");
      await until(() => reactionUsed(ft), "Reaction used");
      // An attack roll with nobody targeted: the GM says whether it hit.
      untarget();
      const [spear] = await t.items(fighter, "dnd5e.equipment24", ["Spear"]);
      try {
        await spear.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
        await until(() => card.content.includes('data-action="fp-halt"'), () => `Hit: Halt on the card: ${card.content}`);
      } finally { await spear.delete(); }
      await cardButton(t, card, "fp-halt");
      await until(() => isHalted(gt), "goblin Halted");
      await until(() => card.content.includes("fp-halt-back"), () => `Move it back on the card: ${card.content}`);
      const away = gt._source.x;
      await cardButton(t, card, "fp-halt-back");
      await until(() => gt._source.x < away, () => where(gt));
      await cardButton(t, card, "fp-unhalt");
      await until(() => !isHalted(gt), "Halt lifted");
    } finally {
      if (isHalted(gt)) await liftHalt(gt);
      await sentinel.delete();
    }
  });

  await step("Sentinel Guardian: a hit on someone else within 5 ft offers the attack; a miss does not", async () => {
    await place(gt, 2, 6);
    await place(at, 3, 6);
    const sentinel = await feat(fighter, "Sentinel");
    try {
      let before = ids();
      await onStrikeMessage({ actorUuid: goblin.uuid, targets: [at.uuid], hit: false, from: game.user.id });
      await pause(500);
      t.ok(!messages().some(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "sentinel"), "no card on a miss");
      const [spear] = await t.items(goblin, "dnd5e.equipment24", ["Spear"]);
      try {
        before = ids();
        t.fixDice(0.22);
        t.target(at);
        await spear.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
        const card = await newCard(before, "sentinel", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
        t.ok(card.content.includes("hit someone else"), `card: ${card.content}`);
        await cardButton(t, card, "fp-guard-skip");
        await until(() => card.content.includes("Skipped."), "skipped");
      } finally { await spear.delete(); }
    } finally {
      await sentinel.delete();
      await parkAlly();
    }
  });

  await step("An NPC holder's sheet opens when a move pauses for its Opportunity Attack", async () => {
    await place(gt, 2, 6);
    await goblin.sheet.close();
    const before = ids();
    const done = run([east(4)]);
    try {
      const card = await newCard(before, "oa", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
      await until(() => goblin.sheet.rendered, "goblin's sheet open");
      resolvePause(card.getFlag(MODULE_ID, "planId"), "stop");
      await done;
    } finally {
      await unplan();
      await goblin.sheet.close();
    }
  });

  await step("Movement ran out card: Allow anyway runs the rest", async () => {
    const before = ids();
    await run([east(9)]);
    const card = await newCard(before, "overspeed");
    await cardButton(t, card, "fp-allow");
    await until(() => ft._source.x === 9 * SQ, () => where(ft));
    t.ok(card.content.includes("GM: allowed"), "card says allowed");
  });

  await step("Reactive Strike house rule 'own movement only': a push into reach posts nothing", async () => {
    const master = await feat(fighter, "Polearm Master");
    const [spear] = await t.items(fighter, "dnd5e.equipment24", ["Spear"]);
    await spear.update({ "system.equipped": true });
    const was = { homebrew: game.settings.get(MODULE_ID, "homebrew"), pamTrigger: game.settings.get(MODULE_ID, "pamTrigger") };
    try {
      await game.settings.set(MODULE_ID, "homebrew", true);
      await game.settings.set(MODULE_ID, "pamTrigger", "ownMove");
      await place(gt, 4, 5);
      await until(() => polearmHolders(gt).length === 1, "fighter holds the polearm");
      let before = ids();
      view();
      await forcedMove(gt, { feet: 10, direction: "w", noAsk: true });
      await until(() => gt._source.x === 2 * SQ, () => where(gt));
      await pause(800);
      t.ok(!messages().some(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "pam"), "no card for a push");
      await game.settings.set(MODULE_ID, "pamTrigger", "raw");
      await place(gt, 4, 5);
      before = ids();
      view();
      await forcedMove(gt, { feet: 10, direction: "w", noAsk: true });
      await newCard(before, "pam");
    } finally {
      await game.settings.set(MODULE_ID, "homebrew", was.homebrew);
      await game.settings.set(MODULE_ID, "pamTrigger", was.pamTrigger);
      await spear.delete();
      await master.delete();
    }
  });

  await step("Escape Artist sets Disengaged with Grappling on and with it off", async () => {
    const was = game.settings.get(MODULE_ID, "grapple");
    const [item] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Boon of Speed", type: "feat",
      system: { activities: { fptestescape0001: { _id: "fptestescape0001", type: "utility", name: "Escape Artist", activation: { type: "bonus" } } } }
    }]);
    try {
      for (const on of [true, false]) {
        await game.settings.set(MODULE_ID, "grapple", on);
        t.equal(grappleOn(), on, "setting applied");
        await item.system.activities.get("fptestescape0001").use({ subsequentActions: false, consume: false }, { configure: false });
        await until(() => isDisengaged(ft), `Disengaged with Grappling ${on ? "on" : "off"}`);
        await setDisengaged(ft, false, "self-test");
      }
    } finally {
      await game.settings.set(MODULE_ID, "grapple", was);
      await item.delete();
    }
  });

  /* ---- Jumping (0.14.0) ---- */

  await barStep("Bar: Jump x and Obstacle check", async () => {
    await press(t, "jumpx");
    await dialog(t, { title: "Jump distance", fields: { x: 2 } });
    await until(() => ledger(ft).jumpMultiplier === 2, () => `multiplier ${ledger(ft).jumpMultiplier}`);
    await savePlan(ft, [{ waypoints: [{ x: 3 * SQ, y: 5 * SQ, elevation: 0, action: "jump", explicit: true, fpJump: "long" }] }]);
    await select(ft);
    const before = ids();
    await press(t, "obstacle");
    const card = await newCard(before, "check", m => m.getFlag(MODULE_ID, "check")?.purpose === "obstacle");
    t.equal(card.getFlag(MODULE_ID, "check").dc, 10, "DC 10");
    // Leave no multiplier behind for later steps.
    await ft.unsetFlag(MODULE_ID, "ledger");
  }, { on: jumpingOn() });

  await step("A new turn's ledger does not bring back an earlier turn's Jump x", async () => {
    await ft.setFlag(MODULE_ID, "ledger", { key: "earlier-turn", bonus: 0, extra: 0, notes: [], jumpMultiplier: 2, jumpDouble: true });
    t.equal(ft.getFlag(MODULE_ID, "ledger")?.jumpMultiplier, 2, "earlier turn's entry stored");
    await updateLedger(ft, { note: "self-test" });
    const now = ft.getFlag(MODULE_ID, "ledger");
    t.ok(now.key === turnKey() && now.notes.includes("self-test"), `written for this turn: ${JSON.stringify(now)}`);
    t.ok(now.jumpMultiplier === undefined && now.jumpDouble === undefined, `earlier entries gone: ${JSON.stringify(now)}`);
    await ft.unsetFlag(MODULE_ID, "ledger");
  });

  await step("Step of the Wind (Focus Point) doubles the jump; Peerless Athlete adds 10 ft", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    const made = await fighter.createEmbeddedDocuments("Item", [{
      name: "Test Focus", type: "feat",
      system: { activities: { fptestwind000001: { _id: "fptestwind000001", type: "utility", name: "Step of the Wind (Focus Point)", activation: { type: "bonus" },
        consumption: { targets: [{ type: "itemUses", target: "", value: "1" }] } } } }
    }, {
      name: "Peerless Athlete", type: "feat",
      system: { activities: { fptestpeerless01: { _id: "fptestpeerless01", type: "utility", activation: { type: "bonus" } } } }
    }]);
    const use = (name, id) => useActivity(made, name, id);
    try {
      t.equal(limitFor(ft, "long", true), 16, "16 ft before");
      await use("Test Focus", "fptestwind000001");
      await until(() => limitFor(ft, "long", true) === 32, () => `32 ft, got ${limitFor(ft, "long", true)}`);
      await use("Peerless Athlete", "fptestpeerless01");
      await until(() => limitFor(ft, "long", true) === 42, () => `42 ft, got ${limitFor(ft, "long", true)}`);
    } finally {
      await setDisengaged(ft, false, "self-test");
      await dropEffects(fighter, e => e.name === "Peerless Athlete");
      for (const item of made) await item.delete();
      await fighter.update({ "system.abilities.str.value": str });
    }
  }, { on: jumpingOn() });

  await step("Boots of Striding and Springing: 30 ft for 10; a ledge is caught; house rule 'a fall'", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    const was = { homebrew: game.settings.get(MODULE_ID, "homebrew"), highJumpDescent: game.settings.get(MODULE_ID, "highJumpDescent") };
    const leap = (col, kind = "long", elevation = 0) => ({ x: col * SQ, y: 5 * SQ, elevation, action: "jump", explicit: true, fpJump: kind });
    try {
      const [boots] = await t.items(fighter, "dnd5e.equipment24", ["Boots of Striding and Springing"]);
      await boots.update({ "system.equipped": true });
      try {
        const p = pricePlan(ft, [leap(7)]);
        t.equal(p.why, null, "30 ft allowed with the boots");
        t.equal(p.cost, 10, "costs 10 ft");
      } finally { await boots.delete(); }
      const ledge = pricePlan(ft, [east(3), leap(3, "high", 8), east(3, 5, { action: "climb", elevation: 8 })]);
      t.ok(ledge.jumps[0]?.caught && !ledge.jumps[0].why, `ledge caught at 8 ft: ${JSON.stringify(ledge.jumps)}`);
      const down = () => pricePlan(ft, [east(3), leap(3, "high", 6)]).steps.some(w => w.fpDown);
      t.ok(down(), "default: comes back down");
      await game.settings.set(MODULE_ID, "homebrew", true);
      await game.settings.set(MODULE_ID, "highJumpDescent", "fall");
      t.ok(!down(), "house rule: no free way down");
    } finally {
      await game.settings.set(MODULE_ID, "homebrew", was.homebrew);
      await game.settings.set(MODULE_ID, "highJumpDescent", was.highJumpDescent);
      await fighter.update({ "system.abilities.str.value": str });
    }
  }, { on: jumpingOn() });

  /* ---- Teleporting (0.15.0) ---- */

  await step("dnd5e's Teleport card button: refused past range, Allow anyway, then it moves with no movement used", async () => {
    const [spell] = await t.items(fighter, "dnd5e.spells24", ["Misty Step"]);
    const activity = spell.system.activities.find(a => a.type === "teleport");
    t.ok(activity, "Misty Step has a Teleport activity");
    // The map click inside core's movement planning can't be faked: a stand-in returns the chosen space.
    let to = null;
    ft.object.planMovement = async () => ({ id: "fp-selftest", origin: origin(ft), destination: { ...origin(ft), ...to, action: "blink" } });
    ft.startMovement = async () => ft.move([{ ...origin(ft), ...to, action: "blink" }], { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
    try {
      const before = ids();
      await activity.use({ consume: false, concentration: { begin: false } }, { configure: false });
      const usage = await until(() => messages().findLast(m => !before.has(m.id) && m.system?.buttons?.some?.(b => b.action === "planTeleport")), "Misty Step card");
      await select(ft);
      to = { x: 9 * SQ, y: 5 * SQ };
      const middle = ids();
      await cardButton(t, usage, "planTeleport");
      const refused = await newCard(middle, "tprefused");
      t.equal(ft._source.x, SQ, "did not move");
      await cardButton(t, refused, "fp-tp-allow");
      await until(() => getOverride(ft)?.allow, "override set");
      await select(ft);
      await cardButton(t, usage, "planTeleport");
      await until(() => ft._source.x === 9 * SQ, () => where(ft));
      await until(() => remainingFor(ft, ["walk"]) === 30, () => where(ft));
    } finally {
      delete ft.object.planMovement;
      delete ft.startMovement;
      await dropEffects(fighter, e => e.statuses.has("concentrating"));
      await spell.delete();
    }
  }, { on: teleportOn() });

  await step("Passenger card: Bring with a map click", async () => {
    await place(gt, 2, 6);
    const door = await feat(fighter, "Dimension Door");
    const start = { x: SQ, y: 5 * SQ, elevation: 0 };
    try {
      await place(ft, 8, 5);
      const before = ids();
      await onTeleported({ tokenUuid: ft.uuid, traitId: "dimension-door", start, to: { x: 8 * SQ, y: 5 * SQ, elevation: 0 }, from: game.user.id });
      const card = await newCard(before, "passengers");
      await cardButton(t, card, "fp-bring");
      await pause(300);
      await clickMap(9, 5);
      await until(() => gt._source.x === 9 * SQ && gt._source.y === 5 * SQ, () => where(gt));
      await until(() => card.content.includes("Brought 1."), () => card.content);
    } finally { await door.delete(); }
  }, { on: teleportOn() });

  await barStep("Bar: GM Teleport with a map click; Effects 'No teleport' makes a planned teleport red", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    const to = { x: 5 * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id: "clouds-jaunt" } };
    try {
      await press(t, "teleport");
      await pause(300);
      await clickMap(4, 5);
      await until(() => ft._source.x === 4 * SQ, () => where(ft));
      await until(() => remainingFor(ft, ["walk"]) === 30, () => `no movement used: ${where(ft)}; counted ${JSON.stringify(ledger(ft).counted ?? null)}; moves ${JSON.stringify((ft.movementHistory ?? []).map(w => [w.movementId, w.action, w.cost]))}`);
      await select(ft);
      await press(t, "effects");
      await dialog(t, { title: "Effects", fields: { what: "noteleport" } });
      await until(() => /Shackles/.test(pricePlan(ft, [to]).why ?? ""), () => `why: ${pricePlan(ft, [to]).why}`);
      await select(ft);
      await press(t, "effects");
      await dialog(t, { title: "Effects", fields: { what: "clear" } });
      await until(() => pricePlan(ft, [to]).why === null, () => `why: ${pricePlan(ft, [to]).why}`);
      const [region] = await scene.createEmbeddedDocuments("Region", [{ name: "no teleport (test)", shapes: [{ type: "rectangle", x: 5 * SQ, y: 5 * SQ, width: SQ, height: SQ }] }]);
      try { await until(() => /blocked by/.test(pricePlan(ft, [to]).why ?? ""), () => `why: ${pricePlan(ft, [to]).why}`); }
      finally { await region.delete(); }
    } finally {
      await dropEffects(fighter, e => e.name === "Dimensional Shackles");
      await jaunt.delete();
    }
  }, { on: teleportOn() });

  await step("A teleport into the air ends in a fall card", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    try {
      if (game.settings.get("dnd5e", "disableFalling")) return;
      const before = ids();
      await run([{ x: 3 * SQ, y: 5 * SQ, elevation: 20, action: "blink", explicit: true, fpTeleport: { id: "clouds-jaunt" } }]);
      await newCard(before, "fall", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
    } finally {
      await ft.update({ elevation: 0 }, { animate: false });
      await fighter._falling;
      if (fighter.statuses.has("falling")) await fighter.toggleStatusEffect("falling", { active: false });
      await jaunt.delete();
    }
  }, { on: teleportOn() });

  /* ---- Spells and features (0.16.0) ---- */

  await barStep("Bar: Extra move menu, then the card's Skip", async () => {
    const before = ids();
    await press(t, "extramove");
    await dialog(t, { title: "Extra move", fields: { move: "withdraw" } });
    await until(() => extraMoveOf(ft)?.id === "withdraw", "Withdraw offered");
    const card = await newCard(before, "extramove");
    await cardButton(t, card, "fp-x-skip");
    await until(() => !extraMoveOf(ft), "skipped");
  }, { on: featureMovesOn() });

  await step("Using Inspiring Movement offers the move; the ally picker gives one to the ally", async () => {
    await place(at, 3, 3);
    const [item] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Inspiring Movement", type: "feat",
      system: { activities: { fptestinspire001: { _id: "fptestinspire001", type: "utility", activation: { type: "reaction" } } } }
    }]);
    try {
      // Using it marks the Reaction, so the GM's Allow anyway may be needed first.
      const before = ids();
      await item.system.activities.get("fptestinspire001").use({ subsequentActions: false, consume: false }, { configure: false });
      let card = await newCard(before, "extramove", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
      await pause(500);
      card = messages().findLast(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "extramove") ?? card;
      if (card.content.includes("fp-x-allow")) {
        const middle = ids();
        await cardButton(t, card, "fp-x-allow");
        card = await newCard(middle, "extramove", m => m.content.includes("fp-x-ally"));
      }
      t.ok(card.content.includes("fp-x-ally"), `Ally button: ${card.content}`);
      await cardButton(t, card, "fp-x-ally");
      await dialog(t, { title: "Inspiring Movement", fields: { who: at.uuid } });
      await until(() => extraMoveOf(at)?.id === "inspiring-ally", "ally has the move");
    } finally {
      if (at.getFlag(MODULE_ID, "extraMove")) await at.unsetFlag(MODULE_ID, "extraMove");
      if (ft.getFlag(MODULE_ID, "extraMove")) await ft.unsetFlag(MODULE_ID, "extraMove");
      await item.delete();
      await parkAlly();
    }
  }, { on: featureMovesOn() });

  await step("Forceful Blow: the move goes only toward the target", async () => {
    await place(gt, 6, 5);
    const [item] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Forceful Blow", type: "feat",
      system: { activities: { fptestforceful01: { _id: "fptestforceful01", type: "utility", activation: { type: "special" } } } }
    }]);
    try {
      t.target(gt);
      await item.system.activities.get("fptestforceful01").use({ subsequentActions: false, consume: false }, { configure: false });
      await until(() => extraMoveOf(ft)?.toward === gt.id, () => JSON.stringify(extraMoveOf(ft)));
      await pause(500);
      t.equal(pricePlan(ft, [east(3)]).why, null, "toward is allowed");
      t.ok(/straight toward/.test(pricePlan(ft, [east(0)]).why ?? ""), `away is red: ${pricePlan(ft, [east(0)]).why}`);
    } finally {
      if (ft.getFlag(MODULE_ID, "extraMove")) await ft.unsetFlag(MODULE_ID, "extraMove");
      await item.delete();
    }
  }, { on: featureMovesOn() });

  await barStep("Bar: Dash picks a Speed; Charger adds 10 ft; Speedy ignores Difficult Terrain", async () => {
    const fly = fighter.system.attributes.movement.fly ?? 0;
    await fighter.update({ "system.attributes.movement.fly": 30 });
    const charger = await feat(fighter, "Charger");
    const speedy = await feat(fighter, "Speedy");
    try {
      await select(ft);
      await press(t, "dash");
      await dialog(t, { title: "Dash:", fields: { speed: "fly" } });
      await until(() => ledger(ft).bonus === 40, () => `bonus ${ledger(ft).bonus}`);
      await until(() => fighter.effects.some(e => e.getFlag(MODULE_ID, "speed")?.id === "speedy"), "Speedy effect");
    } finally {
      await dropEffects(fighter, e => e.getFlag(MODULE_ID, "speed")?.id === "speedy");
      await charger.delete();
      await speedy.delete();
      await fighter.update({ "system.attributes.movement.fly": fly });
    }
  }, { on: featureMovesOn() });

  await step("Charger: a straight run then a melee attack posts Charge Attack", async () => {
    await place(gt, 5, 5);
    const charger = await feat(fighter, "Charger");
    const [spear] = await t.items(fighter, "dnd5e.equipment24", ["Spear"]);
    try {
      await run([east(4)]);
      await until(() => ft.getFlag(MODULE_ID, "straight"), "straight run noted");
      const before = ids();
      t.fixDice(0.22);
      t.target(gt);
      await spear.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
      await newCard(before, "charge");
    } finally {
      await spear.delete();
      await charger.delete();
    }
  }, { on: featureMovesOn() });

  await step("Expeditious Retreat's Bonus Action Dash adds Speed", async () => {
    const spell = await effectOn(fighter, { name: "Concentrating: Expeditious Retreat", statuses: ["concentrating"] });
    try {
      await onDashMessage({ tokenUuid: ft.uuid, speed: "walk", retreat: true, from: game.user.id });
      await until(() => remainingFor(ft, ["walk"]) === 60, () => where(ft));
    } finally { await spell.delete(); }
  }, { on: featureMovesOn() });

  await step("Step of the Wind (Heightened) takes a creature; Destructive Stride +20; Psi-Powered Leap flies", async () => {
    await place(gt, 2, 6);
    const made = await fighter.createEmbeddedDocuments("Item", [{
      name: "Test Focus", type: "feat",
      system: { activities: { fptestheighten01: { _id: "fptestheighten01", type: "utility", name: "Step of the Wind (Heightened)", activation: { type: "bonus" },
        consumption: { targets: [{ type: "itemUses", target: "", value: "1" }] } } } }
    }, { name: "Destructive Stride", type: "feat" }, {
      name: "Psi-Powered Leap", type: "feat",
      system: { activities: { fptestpsileap001: { _id: "fptestpsileap001", type: "utility", activation: { type: "bonus" } } } }
    }]);
    const use = (name, id) => useActivity(made, name, id);
    try {
      const before = ids();
      await use("Test Focus", "fptestheighten01");
      const card = await newCard(before, "carrystep");
      const strides = () => fighter.effects.filter(e => e.getFlag(MODULE_ID, "speed")?.id === "stride").length;
      const copies = globalThis.flightPlanDryRun ? 2 : 1;
      await until(() => strides() === copies && Number(speeds(fighter).walk) === 30 + 20 * copies,
        () => `${strides()} stride effects (want ${copies}), walk ${speeds(fighter).walk}`);
      await cardButton(t, card, "fp-carry");
      await dialog(t, { title: "Step of the Wind", fields: { who: gt.uuid } });
      await until(() => ft.getFlag(MODULE_ID, "drag")?.carry?.includes(gt.id), () => JSON.stringify(ft.getFlag(MODULE_ID, "drag")));
      await use("Psi-Powered Leap", "fptestpsileap001");
      await until(() => Number(speeds(fighter).fly) >= 60, () => `fly ${speeds(fighter).fly}`);
    } finally {
      await setDisengaged(ft, false, "self-test");
      await dropEffects(fighter, e => ["stride", "psi-leap"].includes(e.getFlag(MODULE_ID, "speed")?.id));
      for (const f of ["drag", "stepCarry"]) if (ft.getFlag(MODULE_ID, f)) await ft.unsetFlag(MODULE_ID, f);
      for (const item of made) await item.delete();
    }
  }, { on: featureMovesOn() });

  await step("Water Walking ignores liquid; Levitating holds and then lowers", async () => {
    const ignored = () => fighter.system.attributes.movement.ignoredDifficultTerrain;
    const water = await effectOn(fighter, { name: "Water Walking" });
    try { await until(() => ignored()?.has("liquid"), () => `ignored: ${[...(ignored() ?? [])].join(", ")}`); }
    finally { await water.delete(); }
    await until(() => !ignored()?.has("liquid"), "companion effect removed");
    const float = await effectOn(fighter, { name: "Levitating" });
    try {
      const before = ids();
      await ft.move([{ ...origin(ft), elevation: 10, action: "walk" }], { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
      // dnd5e sets Falling (so a card would follow); levitating holds it back.
      if (!game.settings.get("dnd5e", "disableFalling")) await until(() => fighter.statuses.has("falling"), () => `Falling set: ${where(ft)}`);
      await pause(800);
      t.ok(!messages().some(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "fall"), "no fall card while levitating");
      await float.delete();
      await until(() => ft._source.elevation === 0, () => where(ft));
    } finally {
      if (fighter.effects.get(float.id)) await float.delete();
      if (ft._source.elevation) await ft.update({ elevation: 0 }, { animate: false });
      await fighter._falling;
      if (fighter.statuses.has("falling")) await fighter.toggleStatusEffect("falling", { active: false });
    }
  }, { on: featureMovesOn() });

  await step("Gust of Wind doubles the cost toward the caster", async () => {
    const [region] = await scene.createEmbeddedDocuments("Region", [{ name: "Gust of Wind (test)", shapes: [{ type: "rectangle", x: 0, y: 5 * SQ, width: 14 * SQ, height: SQ }] }]);
    await place(gt, 12, 5);
    const spell = await effectOn(goblin, { name: "Concentrating: Gust of Wind", statuses: ["concentrating"] });
    try { await until(() => pricePlan(ft, [east(3)]).cost === 20, () => `cost ${pricePlan(ft, [east(3)]).cost}`); }
    finally {
      await spell.delete();
      await region.delete();
    }
  }, { on: featureMovesOn() });

  await barStep("Bar: Spider Climb hides the climb check button", async () => {
    await savePlan(ft, [{ waypoints: [east(2, 5, { action: "climb" })] }]);
    await select(ft);
    await until(() => document.querySelector(`${BAR} [data-fp=climb]`), "climb check button");
    const spider = await feat(fighter, "Spider Climb");
    try {
      await select(ft);
      await until(() => !document.querySelector(`${BAR} [data-fp=climb]`), "button gone");
    } finally { await spider.delete(); }
  });

  await barStep("Bar: Ready move, then Readied move now on the goblin's turn", async () => {
    await savePlan(ft, [{ waypoints: [east(3)] }]);
    await select(ft);
    await press(t, "ready");
    await dialog(t, { title: "Ready move", fields: { trigger: "self-test" } });
    await until(() => readyOf(ft), "held");
    await turnOf(gt);
    await select(ft);
    await press(t, "readied");
    await until(() => ft._source.x === 3 * SQ, () => where(ft));
    await until(() => reactionUsed(ft), "Reaction used");
  }, { on: featureMovesOn() });

  /* ---- Companions (0.17.0) ---- */

  await barStep("Bar: Companion of... marks and clears a familiar; a familiar is no Guardian", async () => {
    await select(gt);
    await press(t, "companion");
    await dialog(t, { title: "Companion", fields: { type: "familiar", owner: fighter.uuid } });
    await until(() => goblin.getFlag(MODULE_ID, "companion")?.type === "familiar", "marked");
    await select(gt);
    await press(t, "companion");
    await dialog(t, { title: "Companion", fields: { type: "" } });
    await until(() => !goblin.getFlag(MODULE_ID, "companion"), "cleared");
    await place(gt, 2, 6);
    const sentinel = await feat(fighter, "Sentinel");
    try {
      t.equal(guardiansOf(gt).length, 1, "a Guardian before");
      await setCompanion(ft, goblin.uuid, "familiar");
      t.equal(guardiansOf(gt).length, 0, "a familiar is not offered");
    } finally {
      await setCompanion(ft, null, "");
      await sentinel.delete();
    }
  }, { on: companionsOn() });

  await barStep("Companion types: steed gets Switch to and Run on my turn; summon is placed; own is not moved", async () => {
    await place(at, 5, 3);
    const [cb] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: at.id, sceneId: scene.id, actorId: at.actorId, initiative: 1 }]);
    const after = () => combat.turns.findIndex(c => c.id === cb.id) === combat.turns.findIndex(c => c.tokenId === ft.id) + 1;
    const order = () => combat.turns.map(c => `${c.token?.name} ${c.initiative}`).join(", ");
    try {
      await setCompanion(at, fighter.uuid, "own");
      await pause(500);
      t.ok(!after(), `own turn: not moved, ${order()}`);
      await setCompanion(at, fighter.uuid, "summon");
      await until(after, () => `summon right after, ${order()}`);
      await setCompanion(at, fighter.uuid, "steed");
      await select(ft);
      await press(t, "switch0");
      await until(() => at.object.controlled, "ally selected");
      await savePlan(at, [{ waypoints: [east(6, 3)] }]);
      await at.setFlag(MODULE_ID, "plan", { ...getPlan(at), armed: true });
      await turnOf(gt);
      await turnOf(ft);
      await until(() => at._source.x === 6 * SQ, () => where(at));
    } finally {
      await savePlan(at, []);
      await setCompanion(at, null, "");
      await combat.deleteEmbeddedDocuments("Combatant", [cb.id]);
      view();
      await parkAlly();
    }
  }, { on: companionsOn() });

  /* ---- Mounts (0.18.0) ---- */

  if (mountsOn()) {
    const horseActor = await t.actor({
      name: "Test Steady Horse", type: "npc",
      system: { traits: { size: "lg" }, abilities: { int: { value: 2 } }, attributes: { movement: { walk: 60 }, hp: { value: 20, max: 20 } } },
      prototypeToken: { actorLink: true, width: 2, height: 2, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
    });
    const hs = await t.token(horseActor, { x: 11 * SQ, y: 0 });
    const stable = async () => {
      if (mountOf(ft)) await unlink(ft, "self-test");
      await place(ft, 1, 5);
      await place(hs, 2, 4);
    };
    const unstable = async () => {
      if (mountOf(ft)) await unlink(ft, "self-test");
      const entries = combat.combatants.filter(c => c.tokenId === hs.id).map(c => c.id);
      if (entries.length) await combat.deleteEmbeddedDocuments("Combatant", entries);
      if (fighter.statuses.has("prone")) await fighter.toggleStatusEffect("prone", { active: false });
      if (horseActor.statuses.has("prone")) await horseActor.toggleStatusEffect("prone", { active: false });
      await place(hs, 11, 0);
      view();
    };
    const mountStep = (name, fn) => barStep(name, async () => {
      await stable();
      try { await fn(); } finally { await unstable(); }
    });

    await mountStep("Bar: Rider..., Mount now, Mount Dash, Dismount now with a map click", async () => {
      await combat.createEmbeddedDocuments("Combatant", [{ tokenId: hs.id, sceneId: scene.id, actorId: hs.actorId, initiative: 1 }]);
      await select(hs);
      await press(t, "accepts");
      await dialog(t, { title: "Rider:", fields: { v: "trained" } });
      await until(() => horseActor.getFlag(MODULE_ID, "mount")?.trained, "marked Trained");
      await combat.deleteEmbeddedDocuments("Combatant", combat.combatants.filter(c => c.tokenId === hs.id).map(c => c.id));
      view();
      await select(ft);
      await press(t, "mount");
      await dialog(t, { title: "Mount", fields: { v: "controlled" } });
      await until(() => mountOf(ft)?.id === hs.id && controlOf(hs) === "controlled", "mounted, controlled");
      await until(() => remainingFor(ft, ["walk"]) === 15, () => where(ft));
      await select(ft);
      await press(t, "mountdash");
      await until(() => ledger(hs).mountDash, "Mount Dash marked");
      await select(ft);
      await press(t, "dismount");
      await pause(300);
      await clickMap(4, 4);
      await until(() => !mountOf(ft) && ft._source.x === 4 * SQ, () => where(ft));
    });

    await mountStep("A player's mount request: the GM's Allow mounts them", async () => {
      const player = game.users.getName("Test Player");
      if (!player) return;
      const owner = fighter.ownership[player.id] ?? 0;
      await setAccepts(hs, "untrained");
      await fighter.update({ [`ownership.${player.id}`]: 3 });
      try {
        const before = ids();
        await onMountMessage({ tokenUuid: ft.uuid, mountId: hs.id, control: "independent", from: player.id });
        const card = await newCard(before, "mountask");
        await cardButton(t, card, "fp-mount-yes");
        await until(() => mountOf(ft)?.id === hs.id, "mounted");
      } finally { await fighter.update({ [`ownership.${player.id}`]: owner }); }
    });

    await mountStep("Saddle of the Cavalier card, Make the save anyway; a rider's teleport breaks the link", async () => {
      const saddle = await feat(horseActor, "Saddle of the Cavalier");
      try {
        await doMount(ft, hs, { free: true, override: true });
        const before = ids();
        await horseActor.toggleStatusEffect("prone", { active: true });
        const card = await newCard(before, "saddle");
        const middle = ids();
        await cardButton(t, card, "fp-saddle-anyway");
        const check = await newCard(middle, "check", m => m.getFlag(MODULE_ID, "check")?.purpose === "fallOff");
        await cardButton(t, check, "fp-check-success");
        await until(() => check.getFlag(MODULE_ID, "check")?.resolved, "resolved");
        t.ok(mountOf(ft), "still mounted");
        await ft.move([{ ...origin(ft), x: 8 * SQ, y: 5 * SQ, action: "blink" }], { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
        await until(() => !mountOf(ft), "link broken by the teleport");
      } finally { await saddle.delete(); }
    });

    await mountStep("Influence wait card: Allow anyway clears the wait", async () => {
      await horseActor.unsetFlag(MODULE_ID, "mount");
      const key = fighter.uuid.replaceAll(".", "-");
      await horseActor.setFlag(MODULE_ID, "urged", { [key]: game.time.worldTime + 86400 });
      try {
        const before = ids();
        await onInfluenceMessage({ tokenUuid: ft.uuid, mountId: hs.id, from: game.user.id });
        const card = await newCard(before, "influence");
        await cardButton(t, card, "fp-inf-clear");
        await until(() => !horseActor.getFlag(MODULE_ID, "urged")?.[key], "wait cleared");
      } finally { await horseActor.unsetFlag(MODULE_ID, "urged"); }
    });

    await barStep("Planner: Mount here button marks the last point", async () => {
      await stable();
      await setAccepts(hs, "trained");
      try {
        await plan();
        await clickMap(1, 4);
        await press(t, "mounthere");
        await dialog(t, { title: "Mount", fields: { v: "controlled" } });
        await press(t, "done");
        await until(() => saved()[0]?.waypoints.at(-1)?.fpMount?.id === hs.id, () => JSON.stringify(saved()));
      } finally { await unstable(); }
    });
  }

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
