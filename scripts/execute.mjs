/**
 * GM side: run a submitted plan.
 * Measures the path, stops it where movement runs out, pauses before each Opportunity Attack,
 * and records everything in the movement log.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record as recordMove } from "./movement-log.mjs";
import { findOpportunityAttacks, segmentsFor } from "./geometry.mjs";
import {
  actionsOf, hostilesOf, keep, label, reachOf, reachTester, remainingFor, speedFor, strip, turnKey, updateLedger, usedThisTurn, ledger
} from "./tokens.mjs";
import { postCard } from "./cards.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { recordLeg } from "./requests.mjs";
import { isDisengaged } from "./disengage.mjs";
import { awaiting, reactionUsed } from "./reaction.mjs";
import { consumeOverride, countAs, getOverride } from "./override.mjs";
import { applyAlacrity, cantOpportunityAttack, effectsOn, oaDisadvantage } from "./blocks.mjs";
import { pricePlan } from "./pricing.mjs";
import { repriced } from "./area-core.mjs";
import { barrierCard, enterArea, postAreaDamage, saveStops } from "./spell-areas.mjs";
import { draggedBy } from "./grapple.mjs";
import { midJump } from "./jump.mjs";
import { SPRING } from "./jump-core.mjs";
import { afterLeaps } from "./leaps.mjs";
import { checkHandlers, postCheckCard } from "./checks.mjs";
import { fallHeight, postFallCard } from "./falls.mjs";
import { provokeExempt } from "./hide-core.mjs";
import { isHidden, onHideNoise, postSpotCard, reactionSees, spotStops } from "./hide.mjs";
import { postSkipCard, skipLine } from "./oa-skip.mjs";
import { doMount, mountOf, postDismountCard, ridersOf } from "./mounts.mjs";
import { onTeleported, teleportsOf } from "./teleport.mjs";
import { finishExtra } from "./extra.mjs";
import { cantAttack, gmRuns } from "./companion-core.mjs";
import { fallsFreely, noteStraight } from "./spells.mjs";
import { consumeOnce, passesEveryWall } from "./walls.mjs";
import { readyEntries, readyOf } from "./extra.mjs";
import { closeStrikes, isHalted, openStrike, postStrikeCard, stillAble, strikeStops } from "./strikes.mjs";
import { fallSettled } from "./compat.mjs";

/** Plans being run right now, keyed by plan ID. Holds the resolver for an Opportunity Attack pause. */
export const running = new Map();
const busyTokens = new Set();
export const isBusy = tokenId => busyTokens.has(tokenId);

function gmWhisper() {
  return ChatMessage.getWhisperRecipients("GM").map(u => u.id);
}

/**
 * Run a plan for a token. Called on the active GM's browser only.
 * @param {object} msg  {tokenUuid, waypoints, planId, from}
 */
export async function executePlan(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  if (!tokenDoc) return log().warn("plan: token not found", { tokenUuid: msg.tokenUuid });
  const user = game.users.get(msg.from);
  if (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER")) {
    return log().warn("plan: sender does not own the token", { token: tokenDoc.uuid, user: user?.name });
  }
  if (user && !user.isGM && gmRuns(game.combat, tokenDoc)) {
    ui.notifications.warn(`Flight Plan: ${label(tokenDoc)}'s owner is Incapacitated, so the GM runs it.`);
    return;
  }
  if (busyTokens.has(tokenDoc.id)) {
    ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} is already moving.`);
    return;
  }
  // A rider can't walk while mounted: only a teleport takes it off.
  const riding = mountOf(tokenDoc);
  if (riding && msg.waypoints?.[0]?.action !== "blink") {
    ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} is riding ${label(riding)}. Dismount first, or move the mount.`);
    return;
  }
  // "Mount here" and "Dismount here" end the leg at that point.
  const cut = (msg.waypoints ?? []).findIndex(w => w.fpMount || w.fpDismount);
  if (cut >= 0) msg = { ...msg, waypoints: msg.waypoints.slice(0, cut + 1) };
  busyTokens.add(tokenDoc.id);
  const planId = msg.planId ?? foundry.utils.randomID();
  const record = { planId, token: tokenDoc.uuid, by: user?.name, waypoints: msg.waypoints, movementIds: [] };
  try {
    const prone = !!tokenDoc.actor?.statuses?.has("prone");
    // GM override: price as normal ground, ignore the movement limit and the rules, or skip pauses.
    const override = getOverride(tokenDoc);
    const plan = pricePlan(tokenDoc, msg.waypoints.map(keep), { override });
    // An extra move: its own feet, no movement used, and it may provoke nothing.
    const x = plan.extraMove;
    record.extraMove = x?.id;
    const { steps, allSteps, costs, distances, distance, events, walls, wallAsk } = plan;
    const areasIn = plan.areas;
    const waypoints = plan.points;
    const actions = actionsOf(waypoints).filter(a => a !== "blink");
    const cost = plan.cost;
    let end = plan.end;
    const unlimited = !!(override?.allow || override?.free);
    if (!unlimited && plan.occupied) {
      ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} can't end its move in ${label(plan.occupied)}'s space.`);
      recordMove("plan.occupied", { planId, token: tokenDoc.uuid, other: plan.occupied.uuid });
      if (!msg.fromPlan) await savePlan(tokenDoc, [{ waypoints: msg.waypoints.map(keep) }]);
      return;
    }
    const remaining = remainingFor(tokenDoc, actions);
    record.override = override ?? undefined;
    Object.assign(record, {
      prone, actions, remaining, distance, cost, why: plan.why, stoppedIn: plan.stoppedIn, amber: plan.amber,
      speed: speedFor(tokenDoc.actor, actions), used: usedThisTurn(tokenDoc), ledger: ledger(tokenDoc),
      stepCount: steps.length, end, costs, jumps: plan.jumps, walls: walls?.passes, wallAsk
    });

    // Opportunity Attacks along the part of the path it can actually walk.
    // NPC moves never pause: player characters' Opportunity Attacks go to the GM's hidden Grant card.
    // Disengage: no Opportunity Attacks for the rest of the turn (PHB, Actions).
    record.disengaged = isDisengaged(tokenDoc);
    const noPause = !!(override?.noPause || override?.free);
    // A dragged creature moves along, so the mover never leaves its reach.
    const along = new Set(draggedBy(tokenDoc).map(d => d.token.id));
    const hostiles = tokenDoc.hasPlayerOwner && !record.disengaged && !noPause && x?.provokes !== "never"
      ? hostilesOf(tokenDoc).filter(h => !along.has(h.id) && h.uuid !== x?.from) : [];
    const inReach = reachTester(tokenDoc);
    // Flyby and Agile: leaving reach that way provokes nothing.
    const names = Array.from(tokenDoc.actor?.items ?? [], i => i.name);
    const exempted = new Map();
    const exempt = effectsOn() ? (h, next) => {
      const why = provokeExempt(names, next.action);
      if (why) exempted.set(h, why);
      return why;
    } : undefined;
    const found = findOpportunityAttacks(steps, hostiles, inReach, end, exempt);
    // A familiar can't attack: the GM is told, and may allow it anyway.
    for (const h of found.flatMap(o => o.hostiles).filter(cantAttack)) exempted.set(h, "familiar: can't attack");
    const leaving = found.map(o => ({ ...o, hostiles: o.hostiles.filter(h => !cantAttack(h)) }));
    // A creature that used its Reaction, or is blocked, can't attack. It is listed on the card, greyed.
    const whyNot = h => cantOpportunityAttack(h) ?? (reactionUsed(h) ? `Reaction used (${reactionUsed(h).what})` : null);
    const spent = leaving.flatMap(o => o.hostiles).filter(whyNot).map(h => `${label(h)}: ${whyNot(h)}`);
    const oas = leaving.map(o => ({ ...o, hostiles: o.hostiles.filter(h => !whyNot(h)) })).filter(o => o.hostiles.length);
    // Polearm Master: entering reach. Any mover, whether or not it Disengaged.
    const strikeAt = noPause ? new Map() : strikeStops(tokenDoc, steps, end, { ignore: along });
    // 05 23.3: creatures holding an action for "An enemy enters my reach".
    const readyAt = noPause ? new Map() : readyEntries(tokenDoc, steps, end);
    record.reactiveStrikes = [...strikeAt].map(([index, holders]) => ({ index, holders: holders.map(h => h.uuid) }));
    record.reactionSpent = spent;
    record.opportunityAttacks = oas.map(o => ({ index: o.index, hostiles: o.hostiles.map(h => ({ uuid: h.uuid, name: h.name, reach: reachOf(h.actor) })) }));
    recordMove("plan.measured", record);

    // Leftover path (beyond movement left, or not allowed) becomes the next plan.
    const over = end < steps.length - 1 && !plan.turnEnds;
    // A wall nobody has answered keeps the rest of the path too.
    const atWall = !over && !!wallAsk;
    const leftover = over || atWall ? remainder(allSteps, end, walls) : null;

    // Legs after this one (when it came from a saved plan). Kept for rollback.
    const saved = getPlan(tokenDoc);
    const laterLegs = msg.fromPlan ? (saved?.legs.slice(1) ?? []) : (saved?.legs ?? []);
    record.laterLegs = laterLegs;

    if (atWall) {
      const text = `Flight Plan: ${label(tokenDoc)} stops at a wall. The GM has not said what is beyond.`;
      ui.notifications.info(text);
      recordMove("plan.wallAsk", { planId, token: tokenDoc.uuid, ...wallAsk });
    }
    if (end === 0 && !events.length && !strikeAt.size && !readyAt.size && !oas.some(o => o.index === 0)) {
      if (atWall && !msg.fromPlan) await savePlan(tokenDoc, [{ waypoints: leftover }, ...laterLegs]);
      // A spell wall right beside the creature: nothing moves, but the card that lets it pass still comes.
      if (plan.barrier?.index <= 1) await barrierCard(tokenDoc, plan.barrier);
      if (!over) return;
      if (x) {
        ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} can't make that move (${plan.why === "movement" ? "too far" : plan.why}).`);
        return;
      }
      await postOverSpeed(tokenDoc, record, leftover ?? waypoints);
      if (!msg.fromPlan) await savePlan(tokenDoc, [{ waypoints: leftover ?? waypoints }, ...laterLegs]);
      return;
    }

    const skipped = [...exempted].filter(([h]) => !whyNot(h)).map(([hostile, why]) => ({ hostile, why }));
    if (skipped.length) await postSkipCard(tokenDoc, skipped, planId);

    // Walk the path in pieces, pausing at each Opportunity Attack, wherever a hidden creature comes into an
    // enemy's sight, and wherever the creature drops or stands.
    const oaAt = new Map(oas.map(o => [o.index, o.hostiles]));
    const spotAt = noPause ? new Map() : spotStops(tokenDoc, steps, end);
    // A Long Jump that lands in Difficult Terrain: DC 10 Acrobatics or Prone.
    const landings = new Map(plan.jumps.filter(j => j.difficult && j.to <= end && !override?.free).map(j => [j.to, j]));
    // The first square inside a spell area that asks for a save (05e 28.3a).
    const saveAt = override?.free ? new Map() : saveStops(tokenDoc, areasIn, end);
    const stops = [...new Set([...saveAt.keys(), ...oaAt.keys(), ...spotAt.keys(), ...strikeAt.keys(), ...readyAt.keys(), ...landings.keys(),
      // A step through an answered wall is moved on its own.
      ...(walls?.passes.flatMap(p => [p.step - 1, p.step]) ?? []),
      // A teleport is moved on its own.
      ...plan.teleports.flatMap(t => [t.from, t.to]), ...events.map(e => e.step).filter(i => i > 0 && i < end)])];
    const segs = segmentsFor(stops, end);
    const applied = new Set();
    const applyEvents = async at => {
      for (const e of events.filter(x => x.step === at && !applied.has(x))) {
        applied.add(e);
        if (e.type === "stand") {
          await updateLedger(tokenDoc, { extra: plan.standCost, note: `Stand up (${plan.standCost} ft)` });
          await tokenDoc.actor.toggleStatusEffect("prone", { active: false });
        } else await tokenDoc.actor.toggleStatusEffect("prone", { active: true });
        recordMove(`plan.${e.type}`, { planId, at });
      }
    };
    await applyEvents(0);
    // Acrobatic Movement: no fall while still moving.
    if ((plan.jumps.length || fallsFreely(tokenDoc.actor)) && tokenDoc.actor) midJump.add(tokenDoc.actor.uuid);
    let reached = 0;
    for (const seg of segs) {
      if (seg.to > seg.from) {
        const piece = steps.slice(seg.from + 1, seg.to + 1)
          .filter((s, i, arr) => !s.intermediate || i === arr.length - 1)
          .map(strip);
        const jumpTo = plan.teleports.find(t => t.to === seg.to && t.from === seg.from);
        // Only the step through an answered wall ignores walls.
        // Blade of Disaster passes walls and Wall of Force.
        const throughWall = !jumpTo && (passesEveryWall(tokenDoc) || walls?.passes.some(p => p.step > seg.from && p.step <= seg.to));
        const done = await tokenDoc.move(piece, jumpTo ? { autoRotate: false, constrainOptions: { ignoreWalls: true } }
          : { autoRotate: true, showRuler: true, ...(throughWall ? { constrainOptions: { ignoreWalls: true } } : {}) });
        const id = tokenDoc.movement?.id;
        if (id && !record.movementIds.includes(id)) record.movementIds.push(id);
        if (override?.free || x) await countAs(tokenDoc, id, 0);
        // Core records the price without the drag surcharge (or with terrain being ignored).
        else if (override?.terrain || plan.zephyr || plan.drag || plan.gust || plan.jumps.length || plan.teleports.length || walls || repriced(areasIn)) await countAs(tokenDoc, id, costs[seg.to] - costs[seg.from]);
        if (!done) {
          recordMove("plan.stopped", { planId, at: seg.to });
          log().warn("movement stopped before the end of a piece", { planId, at: seg.to });
          break;
        }
        reached = seg.to;
        for (const p of walls?.passes.filter(p => p.step > seg.from && p.step <= seg.to) ?? []) {
          recordMove("wall", { planId, token: tokenDoc.uuid, wall: p.wallId, side: p.side, type: p.type, feet: p.feet, jump: p.jump, cost: costs[seg.to] - costs[seg.from] });
        }
        if (jumpTo) await afterTeleport(tokenDoc, jumpTo, steps);
      }
      if (seg.to > seg.from && spotAt.has(seg.to) && isHidden(tokenDoc)) {
        const spotters = spotAt.get(seg.to);
        spotAt.delete(seg.to);
        // At the end of the move there is nothing left to hold up.
        if (seg.pause) await pauseForSpot(tokenDoc, spotters, planId);
        else await postSpotCard(tokenDoc, spotters);
      }
      const wasProne = !!tokenDoc.actor?.statuses?.has("prone");
      const wasHeld = !!tokenDoc.actor?.statuses?.has("restrained");
      if (seg.to > seg.from && saveAt.has(seg.to)) {
        const entered = saveAt.get(seg.to);
        saveAt.delete(seg.to);
        let decision = "continue";
        for (const area of entered) {
          const answered = seg.pause ? new Promise(resolve => running.set(planId, resolve)) : null;
          await enterArea(tokenDoc, area, { planId, wait: seg.pause });
          if (answered) decision = await answered;
        }
        if (interrupted(tokenDoc, record, allSteps, seg.to, decision, wasProne, walls)) break;
        if (!wasHeld && tokenDoc.actor?.statuses?.has("restrained")) {
          record.halted = true;
          record.rest = remainder(allSteps, seg.to, walls);
          break;
        }
      }
      if (seg.to > seg.from && landings.has(seg.to)) {
        landings.delete(seg.to);
        await landingCheck(tokenDoc, planId, seg.pause);
        if (interrupted(tokenDoc, record, allSteps, seg.to, "continue", wasProne, walls)) break;
      }
      // Reactive Strike comes first: the creature has just entered reach.
      const strikers = seg.to > 0 && strikeAt.has(seg.to) ? stillAble(strikeAt.get(seg.to)) : [];
      const readiers = seg.to > 0 && readyAt.has(seg.to) ? stillAble(readyAt.get(seg.to)).filter(readyOf) : [];
      if (strikers.length || readiers.length) {
        strikeAt.delete(seg.to);
        readyAt.delete(seg.to);
        record.struck = true;
        // At the end of the move there is nothing left to hold up.
        if (!seg.pause) await postStrikeCard(tokenDoc, strikers, { planId, readiers });
        else {
          const decision = await pauseForReactiveStrike(tokenDoc, strikers, planId, readiers);
          recordMove("plan.strikeDecision", { planId, at: seg.to, decision });
          if (interrupted(tokenDoc, record, allSteps, seg.to, decision, wasProne, walls)) break;
        }
      }
      // Checked again here: a Reaction may have been used since the path was measured.
      let attackers = seg.pause && oaAt.has(seg.to) ? oaAt.get(seg.to).filter(h => !reactionUsed(h) && !cantOpportunityAttack(h)) : [];
      // An Opportunity Attack needs sight of the creature (2024 PHB): Blinded and Invisible always, vision with Hide on.
      const unseen = attackers.filter(h => !reactionSees(h, tokenDoc, strip(steps[seg.to])));
      if (unseen.length) {
        attackers = attackers.filter(h => !unseen.includes(h));
        const lines = unseen.map(hostile => ({ hostile, why: "can't see them" }));
        if (!attackers.length) {
          oaAt.delete(seg.to);
          await postSkipCard(tokenDoc, lines, planId);
        }
      }
      if (attackers.length) {
        oaAt.delete(seg.to);
        const decision = await pauseForOpportunityAttack(tokenDoc, attackers, record,
          [...spent, ...unseen.map(h => skipLine(h, "can't see them"))]);
        recordMove("plan.oaDecision", { planId, at: seg.to, decision });
        if (interrupted(tokenDoc, record, allSteps, seg.to, decision, wasProne, walls)) break;
      }
      await applyEvents(seg.to);
    }
    if (record.movementIds.length) {
      await postAreaDamage(tokenDoc, distances, areasIn, reached);
      // A wall the GM or a save let through is let through once.
      if (tokenDoc.getFlag(MODULE_ID, "barrierPass")) await tokenDoc.unsetFlag(MODULE_ID, "barrierPass");
    }
    if (plan.barrier && !record.stoppedByGM && reached >= plan.barrier.index - 1) await barrierCard(tokenDoc, plan.barrier);
    if (plan.turnEnds && !record.stoppedByGM && !record.becameProne && !record.halted) await updateLedger(tokenDoc, { ended: true, note: "Turn ended by the spell" });

    // The 10 ft jump (Boots, Jump spell) is once a turn.
    if (plan.jumps.some(j => j.spring && j.to <= reached)) await updateLedger(tokenDoc, { set: { jumpSpring: true }, note: `Jump of up to ${SPRING.feet} ft used` });
    // Monster leaps: Leap uses the Bonus Action, Deadly Leap the Action and posts its card.
    if (record.movementIds.length) await afterLeaps(tokenDoc, plan.jumps, reached, steps);
    if (record.movementIds.length) await applyAlacrity(tokenDoc, steps.slice(0, end + 1));

    // Save what is left: the unreached part of this leg (if any), then the later legs.
    if (record.movementIds.length) await consumeOverride(tokenDoc);
    const ranOut = over && !record.stoppedByGM && !record.becameProne && !record.halted;
    const rest = record.becameProne || record.halted ? record.rest : ranOut || (atWall && !record.stoppedByGM) ? leftover : null;
    // A drop beyond a wall: the token passes, then falls. The map is flat, so Flight Plan posts the fall itself.
    const dropped = walls?.fall && reached >= walls.fall.step ? walls.fall : null;
    if (walls) await consumeOnce(tokenDoc, walls.passes.filter(p => p.step <= reached));
    // Falling clears the plan (the fall card does it); don't write it back. dnd5e sets the status just after a move.
    await fallSettled(tokenDoc.actor);
    const falling = !!tokenDoc.actor?.statuses?.has("falling");
    // Left in the air at the end of a jump: now it is a fall.
    if (midJump.delete(tokenDoc.actor?.uuid) && falling && fallHeight(tokenDoc) > 0) await postFallCard(tokenDoc);
    // An extra move is used up by the first move: the plan set aside for it comes back.
    if (x) {
      if (record.movementIds.length) await finishExtra(tokenDoc, { used: true, falling });
      if (dropped) await postFallCard(tokenDoc, { feet: dropped.feet });
      return recordMove("plan.done", { planId, extraMove: x.id, movementIds: record.movementIds });
    }
    if (record.movementIds.length) await noteStraight(tokenDoc, steps.slice(0, reached + 1));
    if (dropped) await postFallCard(tokenDoc, { feet: dropped.feet });
    else if (!falling) await savePlan(tokenDoc, rest?.length ? [{ waypoints: rest }, ...laterLegs] : laterLegs, { armed: false });
    if (record.becameProne) await tokenDoc.setFlag(MODULE_ID, "proneChoice", turnKey());
    if (ranOut) await postOverSpeed(tokenDoc, record, leftover);
    if (record.movementIds.length) {
      const gmEvent = oas.length ? "an Opportunity Attack" : record.struck ? "a Reactive Strike" : (over ? "movement ran out" : null);
      await recordLeg(tokenDoc, { waypoints: msg.waypoints.map(keep), movementIds: record.movementIds, gmEvent, leftover: ranOut });
    }
    await tokenDoc.setFlag(MODULE_ID, "lastMove", {
      planId, waypoints: msg.waypoints, movementIds: record.movementIds, cost: costs[end], t: Date.now()
    });
    recordMove("plan.done", { planId, moved: costs[end], movementIds: record.movementIds, over });
    const last = msg.waypoints.at(-1);
    const arrived = reached === steps.length - 1 && !record.stoppedByGM && !record.becameProne && !record.halted;
    if (arrived && last?.fpMount) {
      const mount = tokenDoc.parent.tokens.find(t => t.id === last.fpMount.id);
      if (mount) await doMount(tokenDoc, mount, { control: last.fpMount.control });
    }
    if (arrived && last?.fpDismount) for (const rider of ridersOf(tokenDoc)) await postDismountCard(rider);
  } catch (err) {
    log().error("executePlan", err, record);
  } finally {
    midJump.delete(tokenDoc.actor?.uuid);
    busyTokens.delete(tokenDoc.id);
    running.delete(planId);
    awaiting.delete(planId);
  }
}

/** A planned teleport has happened: bring passengers, end hiding if it was spoken, say what to spend. */
async function afterTeleport(tokenDoc, tp, steps) {
  const trait = teleportsOf(tokenDoc).find(x => x.id === tp.id);
  if (!trait) return;
  const to = steps[tp.to];
  await onTeleported({
    tokenUuid: tokenDoc.uuid, traitId: trait.id, start: strip(steps[tp.from]), to: { x: to.x, y: to.y, elevation: to.elevation },
    // Planned: only the creatures picked while planning.
    bring: tp.passengers ?? []
  });
  if (trait.verbal && isHidden(tokenDoc)) await onHideNoise({ tokenUuid: tokenDoc.uuid, why: `cast ${trait.name} (Verbal)` });
  ui.notifications.info(`Flight Plan: ${label(tokenDoc)} teleported with ${trait.name}. Spend it on the sheet; don't press its Teleport button.`);
}

/** After a pause: should the move end here? Notes on the record what is left to run. */
function interrupted(tokenDoc, record, steps, at, decision, wasProne, walls) {
  const rest = () => remainder(steps, at, walls);
  // Sentinel Halt: the rest of the path becomes the next plan.
  if (isHalted(tokenDoc)) { record.halted = true; record.rest = rest(); return true; }
  if (decision === "stop") { record.stoppedByGM = true; return true; }
  // Knocked Prone on the way: stop, so the player chooses Stand up or Crawl.
  if (!wasProne && tokenDoc.actor?.statuses?.has("prone")) { record.becameProne = true; record.rest = rest(); return true; }
  return false;
}

/** Stop just inside reach, open an NPC holder's sheet, wait for the GM. */
async function pauseForReactiveStrike(tokenDoc, holders, planId, readiers = []) {
  // Listen before the card exists, so a quick click is not lost.
  const answered = new Promise(resolve => running.set(planId, resolve));
  const attackers = Object.assign([...(holders.length ? holders : readiers)], { what: holders.length ? "Reactive Strike" : `Readied ${readyOf(readiers[0])?.label}` });
  awaiting.set(planId, attackers);
  await postStrikeCard(tokenDoc, holders, { planId, pause: true, readiers });
  for (const h of holders.filter(t => !t.hasPlayerOwner)) {
    try { h.actor?.sheet?.render(true); } catch (err) { log().error("openSheet", err, h.uuid); }
  }
  const decision = await answered;
  awaiting.delete(planId);
  closeStrikes(holders);
  return decision;
}

/** The path after a step, as a plan: clicked points only, and no added way down from a High Jump. */
function remainder(steps, at, walls = null) {
  const rest = steps.slice(at + 1).filter((s, i, arr) => (!s.intermediate || i === arr.length - 1) && !s.fpDown)
    // Water beyond a wall is worked out again when it runs, so the saved point keeps the chosen movement.
    .map(s => keep(s.fpAction ? { ...s, action: s.fpAction } : s));
  // Stopped part way through water or Difficult Terrain beyond a wall: the rest starts in it.
  const ground = walls?.ground[at];
  if (ground && rest.length) rest[0] = { ...rest[0], fpGround: ground };
  return rest;
}

/** Landing in Difficult Terrain (PHB, Long Jump). Waits for the roll when there is more of the move to run. */
async function landingCheck(tokenDoc, planId, wait) {
  const answered = wait ? new Promise(resolve => running.set(planId, resolve)) : null;
  await postCheckCard(tokenDoc, {
    roll: { type: "skill", key: "acr" }, dc: 10, title: "Jump landing",
    reason: "Landed in Difficult Terrain. On a failure: Prone.", purpose: "jumpLand", data: { planId: wait ? planId : null }
  });
  await answered;
}

checkHandlers.jumpLand = async (message, check) => {
  const tokenDoc = await fromUuid(check.tokenUuid);
  if (!tokenDoc?.actor) return;
  if (!check.result?.success && !tokenDoc.actor.statuses.has("prone")) {
    await tokenDoc.actor.toggleStatusEffect("prone", { active: true });
    await postCard({
      kind: "jumpprone", whisper: gmWhisper(), title: "Failed landing", lines: [`${label(tokenDoc)} is Prone.`],
      flags: { tokenUuid: tokenDoc.uuid }, buttons: [{ action: "fp-unprone", label: "Undo Prone", icon: "fa-solid fa-rotate-left", gm: true }]
    });
  }
  const planId = check.data?.planId;
  if (planId && running.has(planId)) resolvePause(planId, "continue");
};

/** Wait for the GM to say whether a hidden creature stays hidden. */
async function pauseForSpot(tokenDoc, enemies, planId) {
  // Listen before the card exists, so a quick click is not lost.
  const answered = new Promise(resolve => running.set(planId, resolve));
  await postSpotCard(tokenDoc, enemies, planId);
  await answered;
}

/** Stop before the token leaves reach, open the attacker's sheet, wait for the GM. */
async function pauseForOpportunityAttack(tokenDoc, hostiles, record, spent = []) {
  const reactions = reactionOptions(tokenDoc.actor);
  const names = hostiles.map(h => label(h)).join(", ");
  const card = await postCard({
    kind: "oa",
    whisper: gmWhisper(),
    title: "Opportunity Attack",
    lines: [
      `${label(tokenDoc)} is about to leave the reach of ${names}.`,
      "Roll the attack from the sheet that just opened, apply any damage, then continue.",
      ...(oaDisadvantage(tokenDoc) ? [`Opportunity Attacks against ${label(tokenDoc)} have Disadvantage (${oaDisadvantage(tokenDoc)}).`] : [])
    ],
    muted: spent,
    flags: { planId: record.planId, tokenUuid: tokenDoc.uuid, hostiles: hostiles.map(h => h.uuid) },
    reactions,
    buttons: [
      { action: "fp-continue", label: "Continue movement", icon: "fa-solid fa-play" },
      { action: "fp-stop", label: "Stop here", icon: "fa-solid fa-stop" }
    ]
  });
  for (const h of hostiles) {
    try { h.actor?.sheet?.render(true); } catch (err) { log().error("openSheet", err, h.uuid); }
  }
  awaiting.set(record.planId, hostiles);
  // Sentinel: the roll that follows may Halt the mover.
  for (const h of hostiles) openStrike(h, tokenDoc, { messageId: card?.id });
  return new Promise(resolve => running.set(record.planId, decision => { awaiting.delete(record.planId); closeStrikes(hostiles); resolve(decision); }));
}

/** Reactions on the mover's sheet the GM can use on the player's behalf. */
function reactionOptions(actor) {
  const out = [];
  for (const item of actor?.items ?? []) {
    for (const activity of item.system?.activities ?? []) {
      if (activity.activation?.type === "reaction") {
        out.push({ uuid: activity.uuid, label: activity.name && activity.name !== item.name ? `${item.name}: ${activity.name}` : item.name });
      }
    }
  }
  return out;
}

async function postOverSpeed(tokenDoc, record, leftover) {
  await postCard({
    kind: "overspeed",
    whisper: gmWhisper(),
    title: record.why && record.why !== "movement" ? "Movement stopped" : record.stoppedIn?.length ? `Movement ran out in ${record.stoppedIn.join(", ")}` : "Movement ran out",
    lines: [
      ...(record.why === "movement" && record.stoppedIn?.length ? [`${record.stoppedIn.join(" and ")} halves Speed here.`] : []),
      ...(record.why && record.why !== "movement" ? [`${record.why}.`] : []),
      `${label(tokenDoc)} planned ${round(record.cost)} ft but had ${round(record.remaining)} ft left.`,
      record.end > 0 ? `Moved ${round(record.costs[record.end])} ft. The rest of the path is saved as their next plan.` : "No movement left. The whole path is saved as their next plan.",
      "Add movement (Dash) from the Flight Plan panel, or roll back and talk it through."
    ],
    flags: { planId: record.planId, tokenUuid: tokenDoc.uuid, movementIds: record.movementIds, original: record.waypoints, laterLegs: record.laterLegs ?? [] },
    buttons: [
      ...(record.movementIds.length ? [{ action: "fp-rollback", label: "Roll back this move", icon: "fa-solid fa-rotate-left" }] : []),
      ...(leftover ? [{ action: "fp-allow", label: "Allow anyway", icon: "fa-solid fa-unlock-keyhole", gm: true }] : [])
    ]
  });
  recordMove("plan.overSpeed", { planId: record.planId, planned: record.cost, remaining: record.remaining, leftover });
}

const round = n => (Number.isFinite(n) ? Math.round(n * 10) / 10 : "?");

/** Undo the recorded moves of a plan and put the original plan back. */
export async function rollback(tokenUuid, movementIds, original, laterLegs = []) {
  const tokenDoc = await fromUuid(tokenUuid);
  if (!tokenDoc) return;
  let undone = 0;
  for (const id of [...(movementIds ?? [])].reverse()) {
    try { if (await tokenDoc.revertRecordedMovement(id)) undone++; } catch (err) { log().error("rollback", err, { id }); }
  }
  if (original?.length) await savePlan(tokenDoc, [{ waypoints: original }, ...laterLegs], { armed: false });
  recordMove("plan.rollback", { token: tokenUuid, movementIds, undone });
  ui.notifications.info(`Flight Plan: rolled back ${undone} move(s) for ${label(tokenDoc)}. Their plan is restored.`);
}

/** Resolve a paused plan from a card button. */
export function resolvePause(planId, decision) {
  const resolve = running.get(planId);
  if (!resolve) {
    ui.notifications.warn("Flight Plan: that movement is no longer waiting (finished, or the page was reloaded).");
    return false;
  }
  running.delete(planId);
  resolve(decision);
  return true;
}
