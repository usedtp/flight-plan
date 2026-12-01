/*
 * Flight Plan self-test: Mounting, riding, falling off and Influence.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { decide } from "./checks.mjs";
import { executePlan } from "./execute.mjs";
import { askToStayOn, controlOf, doDismount, doMount, influenceCheck, influenceWait, mountBlock, mountOf, mountsOn, onInfluenceMessage, onMountMessage, setAccepts, unlink } from "./mounts.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { setMovementLeft } from "./override.mjs";
import { isTurnOf, ledger, origin, remainingFor } from "./tokens.mjs";

/** Mounts (0.18.0). */
export async function mountSteps(t, h) {
  const { SQ, atXY: at, card, clear, combat, east, fighter, ft, gt, place, run, upright, view, turnOrder } = h;
  // Mounts (0.18.0).
  if (mountsOn()) {
    const mounted = () => mountOf(ft);
    const cardOf = (kind, purpose) => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind
      && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid && (!purpose || m.getFlag(MODULE_ID, "check")?.purpose === purpose));
    const big = async (name, disposition) => {
      const actor = await t.actor({
        name, type: "npc",
        system: { traits: { size: "lg" }, abilities: { int: { value: 2 } }, attributes: { movement: { walk: 60, fly: 60 }, hp: { value: 20, max: 20 } } },
        prototypeToken: { actorLink: true, width: 2, height: 2, disposition }
      });
      return { actor, token: await t.token(actor, { x: 3 * SQ, y: 0 }) };
    };
    const horse = await big("Test Horse", CONST.TOKEN_DISPOSITIONS.FRIENDLY);
    const hs = horse.token;
    const entry = () => combat.combatants.find(c => c.tokenId === hs.id);
    const step = async (token) => {
      view();
      await combat.nextTurn();
      view();
      await t.waitFor(() => combat.combatant?.tokenId === token.id, { timeout: 10000, message: `${token.name}'s turn, got ${combat.combatant?.token?.name}` });
    };
    const drive = waypoints => {
      view();
      return executePlan({ type: "submit", tokenUuid: hs.uuid, waypoints, planId: foundry.utils.randomID(), from: game.user.id });
    };
    // The fighter's turn, off any mount, with the horse ahead of it.
    const offMountAndReady = async () => {
      if (mounted()) await unlink(ft, "self-test");
      await place(hs, 12, 0);
      await clear();
      await upright();
      await place(hs, 3, 4);
    };

    await t.step("Mount here at the end of a path costs 15 ft; the horse goes right after the rider", async () => {
      await offMountAndReady();
      await setAccepts(hs, "trained");
      await run([east(2, 5, { fpMount: { id: hs.id, control: "controlled" } })]);
      await t.waitFor(() => mounted()?.id === hs.id, { timeout: 15000, message: "mounted" });
      await t.waitFor(() => ft._source.x === 3.5 * SQ && ft._source.y === 4.5 * SQ, { timeout: 10000, message: `rider centered, at ${ft._source.x},${ft._source.y}` });
      t.equal(remainingFor(ft, ["walk"]), 10, "5 ft walked and 15 ft to mount");
      t.equal(controlOf(hs), "controlled", "controlled");
      const order = turnOrder;
      await t.waitFor(() => combat.turns.findIndex(c => c.id === entry()?.id) === combat.turns.findIndex(c => c.tokenId === ft.id) + 1,
        { timeout: 10000, message: `horse right after the fighter, got ${order()}` });
      t.ok(isTurnOf(hs), "the horse moves on the fighter's turn");
    });

    await t.step("the rider follows the horse, through the air too, and does not fall", async () => {
      await drive([east(6, 4, { action: "fly", elevation: 10 })]);
      await t.waitFor(() => ft._source.x === 6.5 * SQ && ft._source.elevation === 10, { timeout: 15000, message: `rider with the horse, at ${ft._source.x},${ft._source.elevation}` });
      await fighter._falling;
      t.ok(!fighter.statuses.has("falling"), "rider is not Falling");
      t.equal(remainingFor(ft, ["walk"]), 10, "following uses none of the rider's movement");
      await drive([east(6, 4, { action: "fly", elevation: 0 })]);
      await t.waitFor(() => ft._source.elevation === 0, { timeout: 15000, message: "landed with the horse" });
    });

    await t.step("the horse's tracker entry is passed over; Dismount here mid-path costs 15 ft", async () => {
      await step(gt);
      await step(ft);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: `30 ft, got ${remainingFor(ft, ["walk"])}` });
      await drive([east(8, 4, { fpDismount: true }), east(11, 4)]);
      await t.waitFor(() => hs._source.x === 8 * SQ, { timeout: 15000, message: `horse stops at the Dismount here point, at ${hs._source.x / SQ}` });
      await t.waitFor(() => cardOf("dismount"), { timeout: 10000, message: "Dismount here card" });
      await doDismount(ft, { x: 10 * SQ, y: 4 * SQ });
      await t.waitFor(() => !mounted() && ft._source.x === 10 * SQ, { timeout: 10000, message: "off, next to the horse" });
      t.equal(remainingFor(ft, ["walk"]), 15, "half Speed to dismount");
      await step(hs);
    });

    await t.step("mounting is refused while Prone and with under 15 ft left", async () => {
      await offMountAndReady();
      await place(hs, 2, 4);
      await fighter.toggleStatusEffect("prone", { active: true });
      t.equal(mountBlock(ft, hs), "Prone: stand up first", "Prone");
      t.equal(await doMount(ft, hs), false, "not mounted while Prone");
      await upright();
      await setMovementLeft(ft, 10);
      t.equal(mountBlock(ft, hs), "Needs 15 ft, 10 ft left", "short of movement");
      t.equal(await doMount(ft, hs), false, "not mounted");
    });

    await t.step("a horse knocked Prone asks for a Dex save; failing it unseats the rider Prone", async () => {
      await offMountAndReady();
      await place(hs, 2, 4);
      await doMount(ft, hs, { free: true });
      await horse.actor.toggleStatusEffect("prone", { active: true });
      const msg = await t.waitFor(() => cardOf("check", "fallOff"), { timeout: 10000, message: "Stay mounted card" });
      await decide(msg, true);
      t.ok(mounted(), "success: still mounted");
      await horse.actor.toggleStatusEffect("prone", { active: false });
      const again = await askToStayOn(ft, "Self-test.", { auto: true });
      await decide(again, false);
      await t.waitFor(() => !mounted() && fighter.statuses.has("prone"), { timeout: 10000, message: "off and Prone" });
      await upright();
    });

    const ogre = await big("Test Ogre", CONST.TOKEN_DISPOSITIONS.NEUTRAL);
    await t.step("Influence: a failed try blocks another; a success mounts for half Speed", async () => {
      const og = ogre.token;
      await offMountAndReady();
      await place(hs, 12, 0);
      await place(og, 2, 4);
      const before = game.messages.contents.length;
      await onInfluenceMessage({ tokenUuid: ft.uuid, mountId: og.id, from: game.user.id });
      t.ok(game.messages.contents.length > before, "Influence card");
      await decide(await influenceCheck(ft, og, { skill: "per" }), false);
      await t.waitFor(() => influenceWait(ft, og), { message: "24 hour wait" });
      await onInfluenceMessage({ tokenUuid: ft.uuid, mountId: og.id, from: game.user.id });
      t.ok(cardOf("influence").content.includes("fp-inf-clear"), "the next try offers only the GM's bypass");
      await ogre.actor.unsetFlag(MODULE_ID, "urged");
      await decide(await influenceCheck(ft, og, { skill: "per" }), true);
      await t.waitFor(() => mounted()?.id === og.id, { timeout: 10000, message: "mounted the ogre" });
      t.equal(controlOf(og), "independent", "untrained: independent");
      t.equal(remainingFor(ft, ["walk"]), 15, "half Speed");
      await unlink(ft, "self-test");
      await place(og, 12, 3);
    });

    if (mounted()) await unlink(ft, "self-test");
    await upright();
    if (entry()) await combat.deleteEmbeddedDocuments("Combatant", [entry().id]);
    await place(hs, 12, 0);
    view();
  }
}

/** Mounts through the bar, cards and windows. */
export async function mountUiSteps(t, h) {
  const { SQ, ally: at, barStep, cardButton, clickMap, combat, dialog, feat, fighter, ft, ids, key, newCard, pause, place, plan, press, saved, scene, selectToken: select, until, view, whereLeft: where } = h;
  /* ---- Mounts (0.18.0) ---- */

  if (mountsOn()) {
    const horseActor = await t.actor({
      name: "Test Steady Horse", type: "npc",
      system: { traits: { size: "lg" }, abilities: { int: { value: 2 } }, attributes: { movement: { walk: 60 }, hp: { value: 20, max: 20 } } },
      prototypeToken: { actorLink: true, width: 2, height: 2, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
    });
    const hs = await t.token(horseActor, { x: 11 * SQ, y: 0 });
    const parkHorseReady = async () => {
      if (mountOf(ft)) await unlink(ft, "self-test");
      await place(ft, 1, 5);
      await place(hs, 2, 4);
    };
    const parkHorseAway = async () => {
      if (mountOf(ft)) await unlink(ft, "self-test");
      const entries = combat.combatants.filter(c => c.tokenId === hs.id).map(c => c.id);
      if (entries.length) await combat.deleteEmbeddedDocuments("Combatant", entries);
      if (fighter.statuses.has("prone")) await fighter.toggleStatusEffect("prone", { active: false });
      if (horseActor.statuses.has("prone")) await horseActor.toggleStatusEffect("prone", { active: false });
      await place(hs, 11, 0);
      view();
    };
    const mountStep = (name, fn) => barStep(name, async () => {
      await parkHorseReady();
      try { await fn(); } finally { await parkHorseAway(); }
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
      await parkHorseReady();
      await setAccepts(hs, "trained");
      try {
        await plan();
        await clickMap(1, 4);
        await press(t, "mounthere");
        await dialog(t, { title: "Mount", fields: { v: "controlled" } });
        await press(t, "done");
        await until(() => saved()[0]?.waypoints.at(-1)?.fpMount?.id === hs.id, () => JSON.stringify(saved()));
      } finally { await parkHorseAway(); }
    });
  }
}
