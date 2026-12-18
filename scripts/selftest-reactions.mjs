/*
 * Flight Plan self-test: Opportunity Attacks and Reactions: reach, Disengage, blocks, sight, Hide, Sentinel, Polearm Master.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { cantOpportunityAttack, cantReact, clearEffects } from "./blocks.mjs";
import { accept, rollCheck } from "./checks.mjs";
import { isDisengaged, setDisengaged } from "./disengage.mjs";
import { executePlan, resolvePause, running } from "./execute.mjs";
import { answerSpot } from "./features.mjs";
import { forcedMove } from "./forced.mjs";
import { allowHide, endHiding, hiddenState, hideOn, isHidden, onHideMessage, setHidden, spotStays } from "./hide.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { reactionUsed } from "./reaction.mjs";
import { canSee } from "./sight.mjs";
import { polearmReach } from "./strike-core.mjs";
import { guardButton, isHalted, liftHalt, onStrikeMessage, polearmHolders } from "./strikes.mjs";
import { ledger, origin, reachTester, remainingFor, speedFor } from "./tokens.mjs";
import { oaWarning, setAvoid, startPlanning, stopPlanning, summary, undoPoint } from "./planner.mjs";
import { avoidFor, pathOAs } from "./avoid.mjs";
import { reachRings } from "./reach.mjs";

/** Leaving reach pauses for the Opportunity Attack; Disengage does not. */
export async function reachSteps(t, h) {
  const { SQ, atXY: at, card, fighter, ft, goblin, gt, place, run, turnOf } = h;
  await t.step("leaving a hostile's reach pauses for the Opportunity Attack, then continues", async () => {
    // Placed on the goblin's turn, so this step starts at 4,2 with all 30 ft whatever ran before (B80).
    await turnOf(gt);
    await place(ft, 4, 2);
    await turnOf(ft);
    await t.until(() => remainingFor(ft, ["walk"]) === 30, "30 ft at the start of the turn", { timeout: 10000 });
    await gt.update({ x: 5 * SQ, y: 3 * SQ }); // diagonal to the fighter: inside 5 ft reach
    await t.until(() => gt.x === 5 * SQ && gt.y === 3 * SQ, "goblin next to the fighter");
    const done = run([{ x: 2 * SQ, y: 2 * SQ }]);
    const msg = await t.until(() => card("oa"), "Opportunity Attack card", { timeout: 10000 })
      .catch(err => { throw new Error(`${err.message}; token at ${ft.x},${ft.y}, ${remainingFor(ft, ["walk"])} ft left`); });
    t.ok(msg.content.includes("fp-continue") && msg.content.includes("fp-stop"), "card has Continue and Stop");
    t.ok(at(4 * SQ, 2 * SQ), "token waits inside the goblin's reach");
    const planId = msg.getFlag(MODULE_ID, "planId");
    t.ok(running.has(planId), "plan is waiting for the GM");
    t.ok(resolvePause(planId, "continue"), "Continue accepted");
    await done;
    await t.until(() => at(2 * SQ, 2 * SQ), "token finishes the path", { timeout: 10000 });
  });

  // asserts: scripts/execute.mjs:114 (the pause uses reachTester's real reach, not the pick), :421 (card flags.hostiles)
  await t.step("leaving a 10 ft reach pauses for the Opportunity Attack whatever reach the player picked (17j)", async () => {
    const [glaive] = await t.items(goblin, "dnd5e.equipment24", ["Glaive"]);
    try {
      await fighter.unsetFlag(MODULE_ID, "knownReach"); // M31: the pick is replaced, not merged
      await fighter.setFlag(MODULE_ID, "knownReach", { [gt.actorId]: 5 });
      await turnOf(gt);
      await place(ft, 4, 2);
      await turnOf(ft);
      await t.until(() => remainingFor(ft, ["walk"]) === 30, "30 ft at the start of the turn", { timeout: 10000 });
      await gt.update({ x: 6 * SQ, y: 2 * SQ }); // 10 ft from the fighter: inside the Glaive's reach, outside the picked 5 ft
      await t.until(() => gt.x === 6 * SQ && gt.y === 2 * SQ, "goblin 10 ft from the fighter");
      const before = card("oa")?.id;
      const done = run([{ x: 2 * SQ, y: 2 * SQ }]);
      const msg = await t.until(() => (card("oa")?.id !== before ? card("oa") : null), "Opportunity Attack card", { timeout: 10000 })
        .catch(err => { throw new Error(`${err.message}; token at ${ft.x},${ft.y}`); });
      t.equal(JSON.stringify(msg.getFlag(MODULE_ID, "hostiles")), JSON.stringify([gt.uuid]), "the card is about the goblin: the pause uses its real reach, the pick of 5 ft is ignored");
      t.ok(at(4 * SQ, 2 * SQ), "token waits where it is, 10 ft from the goblin");
      t.ok(resolvePause(msg.getFlag(MODULE_ID, "planId"), "continue"), "Continue accepted");
      await done;
      await t.until(() => at(2 * SQ, 2 * SQ), "token finishes the path", { timeout: 10000 });
    } finally {
      await fighter.unsetFlag(MODULE_ID, "knownReach");
      await glaive.delete();
    }
  });

  await t.step("after Disengage, leaving reach does not pause", async () => {
    await gt.update({ x: 3 * SQ, y: 3 * SQ });
    await t.until(() => gt.x === 3 * SQ, "goblin next to the fighter again");
    await setDisengaged(ft, true, "self-test");
    const before = game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
    await run([{ x: 1 * SQ, y: 2 * SQ }]);
    await t.until(() => at(1 * SQ, 2 * SQ), "token walks out of reach", { timeout: 10000 });
    const after = game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
    t.equal(after, before, "no new Opportunity Attack card");
  });
}

/** A used Reaction stops the pause. */
export async function usedReactionStep(t, h) {
  const { SQ, feat, fresh, goblin, gt, noPause, turnOf } = h;
  await t.step("a used Reaction stops the Opportunity Attack pause until the creature's next turn", async () => {
    if (!game.settings.get(MODULE_ID, "trackReactions")) return;
    await fresh();
    const [item] = await goblin.createEmbeddedDocuments("Item", [{
      name: "Test Parry", type: "feat",
      system: { activities: { fptestreaction01: { _id: "fptestreaction01", type: "utility", activation: { type: "reaction" } } } }
    }]);
    await item.system.activities.get("fptestreaction01").use({ subsequentActions: false, consume: false }, { configure: false });
    await t.until(() => reactionUsed(gt), "goblin's Reaction marked used", { timeout: 10000 });
    await noPause([{ x: 4 * SQ, y: 5 * SQ }], 4, 5);
    await turnOf(gt);
    await t.until(() => !reactionUsed(gt), "Reaction back on the goblin's turn");
  });
}

/** On-hit and effect blocks: Shocking Grasp, Arms of Hadar. */
export async function blockSteps(t, h) {
  const { SQ, fighter, fresh, goblin, gt, noPause, turnOf } = h;
  await t.step("a Shocking Grasp hit stops the Opportunity Attack until the goblin's next turn", async () => {
    await fresh();
    t.fixDice(0.53);
    const [spell] = await t.items(fighter, "dnd5e.spells24", ["Shocking Grasp"]);
    const activity = spell.system.activities.find(a => a.type === "attack");
    t.target(gt);
    await activity.rollAttack({}, { configure: false });
    await t.until(() => cantOpportunityAttack(gt), "goblin blocked by the hit", { timeout: 10000 });
    await noPause([{ x: 4 * SQ, y: 5 * SQ }], 4, 5);
    await turnOf(gt);
    await t.until(() => !cantOpportunityAttack(gt), "block gone on the goblin's turn", { timeout: 10000 });
  });

  await t.step("an Arms of Hadar effect stops Reactions", async () => {
    const [effect] = await goblin.createEmbeddedDocuments("ActiveEffect", [{ name: "Arms of Hadar" }]);
    try { t.equal(cantReact(gt), "Arms of Hadar", "goblin can't take Reactions"); } finally { await effect.delete(); }
  });
}

/** Sight and Hide, Flyby and Agile (0.12.0). */
export async function hideSteps(t, h) {
  const { SQ, card, clear, east, feat, fighter, fresh, ft, goblin, gt, lastCard, noPause, place, run, setSpeeds: speeds, state, turnOf, unhide, wallAt } = h;
  await t.step("Hide: the card says who can see the fighter, and behind a wall nobody can", async () => {
    await clear();
    const open = await onHideMessage({ tokenUuid: ft.uuid, from: game.user.id });
    t.ok(open.content.includes("Test Goblin can see Test Fighter"), `in sight: ${open.content}`);
    const wall = await wallAt(6, 0, 6, 10);
    try {
      await t.until(() => canSee(gt, ft) === false, "the wall blocks sight");
      const hidden = await onHideMessage({ tokenUuid: ft.uuid, from: game.user.id });
      t.ok(hidden.content.includes("Test Goblin can't see Test Fighter"), `behind the wall: ${hidden.content}`);
      // The runner rolls d20 = ceil((1 - n) * 20): 0.22 is a 16, 0.12 an 18.
      t.fixDice(0.22);
      const check = await allowHide(hidden);
      await rollCheck(check, { dialog: { configure: false } });
      await t.until(() => state(check).result, "Stealth rolled", { timeout: 10000 });
      t.ok(state(check).result.success, `Stealth succeeds, total ${state(check).result.total}`);
      await accept(check);
      await t.until(() => isHidden(ft), "Hiding", { timeout: 10000 });
      t.ok(fighter.statuses.has("invisible"), "Invisible");
      t.equal(hiddenState(ft).dc, state(check).result.total, "the total is the DC to find it");
    } finally {
      await wall.delete();
      await unhide();
    }
  });

  await t.step("Hidden movement: coming into the goblin's sight pauses; Stays hidden walks on", async () => {
    await turnOf(gt);
    await place(ft, 2, 2);
    await place(gt, 8, 2);
    await savePlan(ft, []);
    await turnOf(ft);
    const wall = await wallAt(5, 0, 5, 5);
    try {
      await t.until(() => canSee(gt, ft, { unhidden: true }) === false, "the wall blocks sight");
      await setHidden(ft, 16);
      const done = run([{ x: 2 * SQ, y: 8 * SQ }]);
      const msg = await t.until(() => lastCard("spot"), "In sight card", { timeout: 10000 });
      t.ok(ft._source.y < 8 * SQ, "waiting on the way");
      await answerSpot(msg, spotStays);
      await done;
      await t.until(() => ft._source.y === 8 * SQ, "walks on", { timeout: 15000 });
      t.ok(isHidden(ft) && hiddenState(ft).seen.includes(gt.id), "still hidden, goblin remembered");
    } finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await wall.delete();
      await unhide();
      await savePlan(ft, []);
    }
  });

  await t.step("a goblin's Perception 18 offers Found first, and an attack roll ends hiding", async () => {
    await clear();
    await setHidden(ft, 16);
    try {
      t.fixDice(0.12);
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const find = await t.until(() => lastCard("find"), "Search card", { timeout: 10000 });
      t.ok(find.content.indexOf("fp-found") < find.content.indexOf("fp-notfound"), `Found first: ${find.content}`);
      t.fixDice(0.53);
      const spell = fighter.items.find(i => i.name === "Shocking Grasp") ?? (await t.items(fighter, "dnd5e.spells24", ["Shocking Grasp"]))[0];
      t.target(gt);
      await spell.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
      await t.until(() => !isHidden(ft), "no longer hidden", { timeout: 10000 });
      await t.until(() => lastCard("hideend"), "Keep hidden card");
    } finally {
      await unhide();
      await clearEffects(gt);
    }
  });

  await t.step("no Opportunity Attack on a hidden fighter, or from a Blinded goblin", async () => {
    await fresh();
    await setHidden(ft, 16);
    try {
      await noPause([east(4)], 4, 5);
      await t.until(() => lastCard("oaskip")?.content.includes("see them"), "GM note");
    } finally { await unhide(); }
    await fresh();
    try {
      await goblin.toggleStatusEffect("blinded", { active: true });
      await noPause([east(4)], 4, 5);
    } finally { await goblin.toggleStatusEffect("blinded", { active: false }); }
  });

  // asserts: hide.mjs reactionSees, FP-10: Blinded and Invisible count with the Hide setting off
  await t.step("Hide setting off: still no Opportunity Attack on an Invisible fighter, or from a Blinded goblin", async () => {
    const was = game.settings.get(MODULE_ID, "hide");
    await game.settings.set(MODULE_ID, "hide", false);
    try {
      await fresh();
      await fighter.toggleStatusEffect("invisible", { active: true });
      try {
        await noPause([east(4)], 4, 5);
        await t.until(() => lastCard("oaskip")?.content.includes("see them"), "GM note");
      } finally { await fighter.toggleStatusEffect("invisible", { active: false }); }
      await fresh();
      await goblin.toggleStatusEffect("blinded", { active: true });
      try { await noPause([east(4)], 4, 5); } finally { await goblin.toggleStatusEffect("blinded", { active: false }); }
    } finally { await game.settings.set(MODULE_ID, "hide", was); }
  });

  await t.step("Flyby when flying, and Agile, provoke nothing", async () => {
    await fresh();
    await speeds(fighter, { fly: 30 });
    const flyby = await feat(fighter, "Flyby");
    try { await noPause([east(4, 5, { action: "fly" })], 4, 5); }
    finally { await flyby.delete(); await speeds(fighter, { fly: 0 }); }
    await fresh();
    const agile = await feat(fighter, "Agile");
    try { await noPause([east(4)], 4, 5); }
    finally { await agile.delete(); }
  });
}

/** Sentinel and Polearm Master (0.13.0). */
export async function strikeSteps(t, h) {
  const { SQ, atXY: at, card, cardAbout, combat, east, feat, fighter, fresh, ft, goblin, gt, lastCard, place, run, spearFor, stab, turnOf, unhalt, view } = h;
  await t.step("Sentinel: a Disengage within 5 ft offers the attack; its hit Halts until the turn ends", async () => {
    await fresh();
    await goblin.update({ "system.attributes.ac": { calc: "flat", flat: 5 } });
    const sentinel = await feat(fighter, "Sentinel");
    const spear = await spearFor(fighter);
    try {
      await setDisengaged(gt, true, "self-test");
      const msg = await t.until(() => lastCard("sentinel"), "Sentinel card");
      await guardButton(msg);
      t.ok(reactionUsed(ft), "Reaction used");
      await stab(spear, gt);
      await t.until(() => isHalted(gt), "goblin Halted", { timeout: 10000 });
      await t.until(() => speedFor(goblin, ["walk"]) === 0, "Speed 0");
      await turnOf(gt);
      await t.until(() => !isHalted(gt), "Halt gone when the turn ends", { timeout: 10000 });
    } finally {
      await unhalt();
      await spear.delete();
      await sentinel.delete();
    }
  });

  await t.step("Sentinel: a hit from the paused Opportunity Attack Halts the mover and keeps the rest of the path", async () => {
    await fresh();
    const sentinel = await feat(goblin, "Sentinel");
    const spear = await spearFor(goblin);
    try {
      const before = card("oa")?.id;
      const done = run([east(4)]);
      const msg = await t.until(() => (card("oa")?.id !== before ? card("oa") : null), "Opportunity Attack card", { timeout: 10000 });
      await stab(spear, ft);
      await t.until(() => isHalted(ft), "fighter Halted", { timeout: 10000 });
      await t.until(() => msg.content.includes("fp-unhalt"), "Allow anyway on the card");
      t.ok(!msg.content.includes('data-action="fp-continue"'), "no Continue while Halted");
      resolvePause(msg.getFlag(MODULE_ID, "planId"), "stop");
      await done;
      t.equal(remainingFor(ft, ["walk"]), 0, "no movement left");
      t.equal(getPlan(ft)?.legs[0].waypoints.at(-1).x, 4 * SQ, "the rest is the next plan");
    } finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await unhalt();
      await spear.delete();
      await sentinel.delete();
      await savePlan(ft, []);
    }
  });

  await t.step("Polearm Master: a move into reach pauses on the first square inside", async () => {
    await fresh();
    await place(gt, 5, 5);
    const master = await feat(fighter, "Polearm Master");
    const spear = await spearFor(fighter);
    try {
      await turnOf(gt);
      await t.until(() => !reactionUsed(ft), "fighter's Reaction free");
      // The goblin was just moved to set up. Its whole Speed has to be back before it plans.
      await gt.clearMovementHistory();
      await t.until(() => remainingFor(gt, ["walk"]) === 30, "goblin has 30 ft", { timeout: 10000 });
      view();
      const done = executePlan({ type: "submit", tokenUuid: gt.uuid, waypoints: [east(2), east(2, 3)], planId: foundry.utils.randomID(), from: game.user.id });
      const msg = await t.until(() => cardAbout("pam", gt), "Reactive Strike card", { timeout: 15000 });
      t.equal(gt._source.x, 2 * SQ, "stopped just inside reach");
      t.equal(gt._source.y, 5 * SQ, "stopped just inside reach");
      t.ok(msg.content.includes("fp-continue"), `Continue on the card: ${msg.content}`);
      t.ok(msg.content.includes("fp-strike"), `Grant on the card: ${msg.content}`);
      await stab(spear, gt);
      await t.until(() => reactionUsed(ft)?.what === "Reactive Strike", "Reaction used", { timeout: 10000 });
      resolvePause(msg.getFlag(MODULE_ID, "planId"), "continue");
      await done;
      await t.until(() => gt._source.y === 3 * SQ, "goblin finishes", { timeout: 15000 });
      t.equal(cardAbout("pam", gt).id, msg.id, "a planned move posts no second card");

      // A push into reach can't be paused: the GM is told it is available.
      await fresh();
      await place(gt, 4, 5);
      view();
      await t.until(() => !reactionUsed(ft), "fighter's Reaction free again", { timeout: 10000 });
      const before = cardAbout("pam", gt)?.id;
      // What the move hook saw, so a failure names its cause.
      const seen = [];
      const watch = Hooks.on("moveToken", (doc, movement, operation) => {
        if (doc.id !== gt.id) return;
        const pos = w => `${(w?.x ?? NaN) / SQ},${(w?.y ?? NaN) / SQ}`;
        seen.push(`from ${pos(movement.origin)} via ${(movement.passed?.waypoints ?? []).map(pos).join(" ")} displaced=${!!operation?.[MODULE_ID]?.displaced} method=${movement.method}`);
      });
      let after;
      try {
        const moved = await forcedMove(gt, { feet: 10, direction: "w", noAsk: true });
        after = await t.until(() => (cardAbout("pam", gt)?.id !== before ? cardAbout("pam", gt) : null), "Reactive Strike available card", { timeout: 10000 })
          .catch(err => {
            throw new Error(`${err.message}; moved=${JSON.stringify(moved)} goblin=${gt._source.x / SQ},${gt._source.y / SQ} hooks=[${seen.join(" | ")}] testCombat=${game.combat?.id === combat.id} used=${JSON.stringify(reactionUsed(ft))} holders=${polearmHolders(gt).length} reach=${polearmReach(fighter)}`);
          });
      } finally { Hooks.off("moveToken", watch); }
      t.ok(!after.content.includes('data-action="fp-continue"'), "nothing waits");
    } finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await spear.delete();
      await master.delete();
      await savePlan(gt, []);
    }
  });
}

/** A dark scene: sight decides the Opportunity Attack. */
export async function darkSteps(t, h) {
  const { SQ, east, fresh, ft, goblin, gt, noPause, until, view } = h;
  const scene = ft.parent;
  const before = { tokenVision: scene.tokenVision, "environment.globalLight.enabled": true, "environment.darknessLevel": scene.environment.darknessLevel };
  const senses = (key, range) => goblin.update({ [`system.attributes.senses.ranges.${key}`]: range });
  await scene.update({ tokenVision: true, "environment.globalLight.enabled": false, "environment.darknessLevel": 1 });
  try {
    await t.step("Dark: a goblin without special senses sees nothing and gets no Opportunity Attack", async () => {
      await fresh();
      await until(() => canSee(gt, ft) === false, `goblin can't see, got ${canSee(gt, ft)}`);
      await noPause([east(4)], 4, 5);
    });
    for (const [key, name] of [["darkvision", "Darkvision"], ["blindsight", "Blindsight"], ["truesight", "Truesight"]]) {
      await t.step(`Dark: with ${name} the goblin sees and the move pauses`, async () => {
        await fresh();
        let done = null;
        try {
          await senses(key, 60);
          await until(() => canSee(gt, ft) === true, `goblin sees with ${name}, got ${canSee(gt, ft)}`);
          const last = () => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "oa" && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
          const old = last()?.id;
          view();
          done = executePlan({ type: "submit", tokenUuid: ft.uuid, waypoints: [east(4)], planId: foundry.utils.randomID(), from: game.user.id });
          const msg = await t.until(() => (last()?.id !== old ? last() : null), "Opportunity Attack card", { timeout: 10000 });
          t.ok(resolvePause(msg.getFlag(MODULE_ID, "planId"), "stop"), "stopped");
          await done;
          t.ok(ft._source.x < 4 * SQ, "stopped before the end");
        } finally {
          for (const planId of running.keys()) resolvePause(planId, "stop");
          await senses(key, 0);
          await savePlan(ft, []);
        }
      });
    }
  } finally {
    await scene.update(before);
  }
}

/** Activities that take Disengage are detected, also when their name does not say so (B47: Patient Defense, Evasive Footwork). */
export async function cunningActionStep(t, h) {
  const { feat, fighter, fresh, ft, until } = h;
  await t.step("Disengage: Cunning Action, Patient Defense and Evasive Footwork activities are detected", async () => {
    await fresh();
    const use = async (itemName, activityName, grants = true) => {
      const [item] = await fighter.createEmbeddedDocuments("Item", [{
        name: itemName, type: "feat",
        system: { activities: { fptestdisengage1: { _id: "fptestdisengage1", type: "utility", name: activityName, activation: { type: "bonus" } } } }
      }]);
      try {
        await item.system.activities.get("fptestdisengage1").use({ subsequentActions: false, consume: false }, { configure: false });
        // The newest ledger note names this item, so a late Disengage left over from the use before cannot pass it.
        const note = `Disengage (${itemName})`;
        if (grants) await until(() => isDisengaged(ft) && ledger(ft).notes.at(-1) === note, () => `${itemName}: ${activityName} sets Disengaged with note "${note}", ledger: ${JSON.stringify(ledger(ft))}`);
        else await t.never(() => isDisengaged(ft), `${itemName}: ${activityName} does not set Disengaged`, { ms: 1000 });
      } finally {
        await setDisengaged(ft, false, "self-test");
        await item.delete();
      }
      t.equal(isDisengaged(ft), false, `Disengaged cleared after ${activityName}`);
    };
    await use("Fighter", "Second Wind", false);
    await use("Cunning Action", "Disengage");
    await use("Monk's Focus", "Patient Defense");
    await use("Battle Master", "Evasive Footwork");
  });
}

/** Hiding, Sentinel and Opportunity Attack cards through the map and cards. */
export async function hideUiSteps(t, h) {
  const { SQ, ally: at, cardButton, east, feat, fighter, ft, goblin, gt, ids, messages, newCard, parkAlly, place, run, cleanStep: step, unplan, untarget, until, view, wallAt, whereLeft: where } = h;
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
      await t.never(() => !isHidden(ft), "hiding ended after the miss (it must stay hidden)", { ms: 1500 });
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
      await t.never(() => messages().some(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "sentinel"), "a Sentinel card on a miss", { ms: 500 });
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
}

/** Reactive Strike house rule 'own movement only'. */
export async function reactiveStrikeRuleStep(t, h) {
  const { SQ, feat, fighter, gt, ids, messages, newCard, place, cleanStep: step, until, view, whereLeft: where } = h;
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
      await t.never(() => messages().some(m => !before.has(m.id) && m.getFlag(MODULE_ID, "kind") === "pam"), "a Polearm Master card for a push", { ms: 800 });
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
}

/**
 * 0.25.0: the Opportunity Attack warning while planning and the Avoid row (05 section 17g). These call this build's
 * planner directly (not the bar), so they run in the dry run too. The bar's How and Avoid rows are in selftest-bar.mjs.
 */
export async function avoidSteps(t, h) {
  const { SQ, clickMap, dropEffects, effectOn, feat, fighter, ft, goblin, gt, mapLabels: labels, place, cleanStep: step, until } = h;
  const names = () => oaWarning().names;
  const preview = () => JSON.stringify(summary()?.preview);
  const at = (col, row, action = "walk") => ({ x: col * SQ, y: row * SQ, elevation: 0, action });
  const ids = token => avoidFor(token).map(a => a.id).join(",");
  const itemNames = actor => actor.items.map(i => i.name).join(", ");

  await step("Planning: a path out of an enemy's reach warns and marks the point; a path that stays in reach does not", async () => {
    await place(gt, 2, 5); // next to the fighter at column 1
    startPlanning(ft, () => {});
    try {
      await clickMap(1, 8);
      await until(() => names().length, () => `a warning, preview ${preview()}`);
      t.equal(names().join(","), "Test Goblin", `warning names, preview ${preview()}`);
      t.equal(oaWarning().text, "This path provokes an Opportunity Attack: Test Goblin.", "bar text");
      t.ok(labels().includes("Opportunity Attack: Test Goblin"), `map label, labels: ${labels().join(" / ")}`);
      undoPoint();
      await clickMap(1, 6); // diagonal to the goblin: still within 5 ft
      await until(() => summary()?.preview?.[0]?.marks?.length, () => `the new point priced, preview ${preview()}`);
      t.equal(names().join(","), "", `no warning when it stays in reach, preview ${preview()}`);
      t.ok(!labels().some(x => x.startsWith("Opportunity Attack")), `no map label, labels: ${labels().join(" / ")}`);
    } finally { await stopPlanning(false); }
  });

  await step("Planning: Avoid Disengage removes the warning and picking it again brings it back; nothing is spent", async () => {
    await place(gt, 2, 5);
    startPlanning(ft, () => {});
    try {
      await clickMap(1, 8);
      await until(() => names().length, () => `a warning first, preview ${preview()}`);
      setAvoid("disengage");
      t.equal(names().join(","), "", `no warning with Disengage picked, preview ${preview()}`);
      t.equal(oaWarning().why, "Disengage", "what removed it");
      t.equal(!!ledger(ft).disengaged, false, `the module did not Disengage for them: ${JSON.stringify(ledger(ft))}`);
      setAvoid("disengage");
      t.equal(names().join(","), "Test Goblin", `warning back after unpicking, preview ${preview()}`);
    } finally { await stopPlanning(false); }
  });

  await step("Planning: a player assumes 5 ft reach; the GM's warning uses the enemy's real reach", async () => {
    const [glaive] = await t.items(goblin, "dnd5e.equipment24", ["Glaive"]);
    try {
      t.equal(glaive.system.range.reach, 10, "Glaive reach");
      await place(gt, 3, 5); // 10 ft from the fighter at column 1
      const west = [at(1, 5), at(0, 5)]; // 10 ft to 15 ft from the goblin
      t.equal(pathOAs(ft, west, 1, { gm: true }).list.map(o => o.names.join(",")).join(";"), "Test Goblin", "GM: leaves the 10 ft reach");
      t.equal(pathOAs(ft, west, 1, { gm: false }).list.length, 0, "player: 10 ft away is outside an assumed 5 ft reach");
      await place(gt, 2, 5);
      t.equal(pathOAs(ft, west, 1, { gm: false }).list.map(o => o.names.join(",")).join(";"), "Test Goblin", "player: leaves 5 ft");
      t.equal(pathOAs(ft, [at(1, 5), at(1, 8)], 1, { gm: true }).list.map(o => o.names.join(",")).join(";"), "Test Goblin", "walking that path provokes");
      t.equal(pathOAs(ft, [at(1, 5), at(1, 8, "blink")], 1, { gm: true }).list.length, 0, "teleporting the same path never provokes");
    } finally { await glaive.delete(); }
  });

  // asserts: scripts/reach.mjs:36 (reachRings feet, squares), :17 (thoughtReach)
  await step("Planning: the reach rings follow the player's pick, and the GM's follow the real reach (17j)", async () => {
    const [glaive] = await t.items(goblin, "dnd5e.equipment24", ["Glaive"]);
    try {
      await place(gt, 3, 5);
      await fighter.unsetFlag(MODULE_ID, "knownReach"); // M31: the pick is replaced, not merged
      await fighter.setFlag(MODULE_ID, "knownReach", { [gt.actorId]: 10 });
      const ring = gm => reachRings(ft, { gm }).find(r => r.id === gt.id);
      // The squares the module's own reach test says are inside 10 ft, counted here without the goblin's own square.
      const inside = reach => { const test = reachTester(ft, () => reach); let n = 0;
        for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) if ((dx || dy) && test({ x: gt._source.x + dx * SQ, y: gt._source.y + dy * SQ, elevation: gt._source.elevation, width: 1, height: 1 }, gt)) n++;
        return n; };
      t.equal(ring(false)?.feet, 10, `player ring at the picked reach: ${JSON.stringify(reachRings(ft, { gm: false }).map(r => [r.name, r.feet]))}`);
      t.equal(ring(false)?.squares.length, inside(10), "player ring squares are the squares inside 10 ft");
      t.equal(ring(true)?.feet, 10, "GM ring is the real reach (Glaive 10 ft)");
      await fighter.unsetFlag(MODULE_ID, "knownReach");
      await fighter.setFlag(MODULE_ID, "knownReach", { [gt.actorId]: 5 });
      t.equal(ring(false)?.feet, 5, "player pick 5 ft: ring at 5 ft");
      t.equal(ring(false)?.squares.length, inside(5), "player ring squares are the squares inside 5 ft");
      t.equal(ring(true)?.feet, 10, "the GM ring ignores the pick");
    } finally {
      await fighter.unsetFlag(MODULE_ID, "knownReach");
      await glaive.delete();
    }
  });

  await step("Avoid row: only what the fighter has, with its cost (Cunning Action yes, the Haste spell no, its Hasted effect yes)", async () => {
    const made = [await feat(fighter, "Cunning Action")];
    try {
      const [haste] = await fighter.createEmbeddedDocuments("Item", [{ name: "Haste", type: "spell", system: { level: 3 } }]);
      made.push(haste);
      t.equal(ids(ft), "disengage,cunning", `with Cunning Action and the Haste spell (items: ${itemNames(fighter)})`);
      t.equal(avoidFor(ft).find(a => a.id === "cunning")?.cost, "Bonus Action", "Cunning Action cost");
      await effectOn(fighter, { name: "Hasted" }); // the name dnd5e's Haste spell applies
      await until(() => ids(ft).includes("haste"), () => `Hasted effect adds it: ${ids(ft)}`);
      t.equal(ids(ft), "disengage,cunning,haste", "with the Hasted effect");
    } finally {
      for (const i of made) await i.delete();
      await dropEffects(fighter, e => e.name === "Hasted");
    }
    t.equal(ids(ft), "disengage", `cleaned up: ${ids(ft)} (items: ${itemNames(fighter)})`);
  });

  await step("GM moving an NPC: Flyby flying out of reach gives no warning, walking out does; Nimble Escape is offered", async () => {
    const made = [await feat(goblin, "Flyby"), await feat(goblin, "Nimble Escape")];
    try {
      await place(gt, 2, 5);
      const out = action => pathOAs(gt, [at(2, 5), at(5, 5, action)], 1, { gm: true }).list.map(o => o.names.join(",")).join(";");
      t.equal(out("fly"), "", "flying out with Flyby");
      t.equal(out("walk"), "Test Fighter", "walking out with Flyby");
      t.equal(ids(gt), "disengage,nimble,flyby", `goblin's Avoid row (items: ${itemNames(goblin)})`);
    } finally { for (const i of made) await i.delete(); }
  });
}
