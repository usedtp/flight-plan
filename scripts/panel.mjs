/**
 * The Flight Plan bar at the bottom of the screen.
 * Player: Plan path (click the map), New leg, Execute / Run on my turn, Stand up, report.
 * GM: movement left for the current combatant, Dash, +5, -5, Run their plan.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { standUpCost } from "./geometry.mjs";
import { activeCombat, extraMoveOf, inCombat, isTurnOf, label, ledger, remainingFor, speedFor, speeds, actionsOf, tokenSpeed, updateLedger, usedThisTurn } from "./tokens.mjs";
import { dismiss, isDismissed, restore } from "./dismiss.mjs";
import { companionInfo, companionsOn, gmRuns } from "./companion-core.mjs";
import { clearPlan, getPlan, savePlan, setArmed, submit } from "./plan.mjs";
import { changeElevation, clearAll, isPlanning, JUMPS, legCosts, MOVE_ACTIONS, newLeg, nextElevation, nextLeg, plannedProne, session, setAction, setProne, startPlanning, stopPlanning, summary, undoPoint , bringable, openBringMenu, placing, teleportChoices } from "./planner.mjs";
import { openTeleportMenu } from "./teleport.mjs";
import { constraintText } from "./constraints.mjs";
import { openCompelMenu } from "./compel.mjs";
import { postCheckCard } from "./checks.mjs";
import { reportBar } from "./report.mjs";
import { askBeyond } from "./walls.mjs";
import { addGrip, applyPos } from "./drag.mjs";
import { isDisengaged, requestDisengage } from "./disengage.mjs";
import { movedLegs, requestBack, requestExtraMovement, undoLastLeg } from "./requests.mjs";
import { reactionUsed, toggleReaction, trackingOn } from "./reaction.mjs";
import { askAllow, describeOverride, getOverride, openOverrideMenu } from "./override.mjs";
import { cantOpportunityAttack, effectsOn, openEffectsMenu } from "./blocks.mjs";
import { openForcedMenu, openSwapMenu } from "./forced.mjs";
import { holdBar } from "./hold-bar.mjs";
import { holdText } from "./grapple.mjs";
import { cantJump, isAthlete, jumpingOn, limitText, openJumpMultiplier } from "./jump.mjs";
import { isHalted } from "./strikes.mjs";
import { NO_CLIMB_CHECK } from "./movement-traits.mjs";
import { dashButton, featureMovesOn, hasted, onRetreat, retreating } from "./spells.mjs";
import { openCompanionMenu, switchTargets, switchTo } from "./companions.mjs";
import { accepts, controlOf, dismountBlock, dismountNow, influenceNow, influenceWait, mountBlock, mountDashNow, mountNow, mountOf, mountText, mountsOn, openAcceptMenu, rideable, ridersOf } from "./mounts.mjs";
import { mountCost } from "./mounts-core.mjs";
import { dismountHere, lastPoint, mountable, mountHere } from "./planner.mjs";
import { openExtraMenu, readyMove, readyOf, requestReadied, skipExtra } from "./extra.mjs";
import { costOfHide, endHiding, hiddenState, hideOn, isHidden, requestHide } from "./hide.mjs";
import { acceptProposal, declineProposal, getProposal, plansAsProposal, sendProposal, takeProposalForEdit, withdrawProposal } from "./proposals.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
let el = null;

function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

/** "Walk 10 / Fly 30": what is left for each Speed the creature has. */
function speedsLeft(t) {
  const l = ledger(t);
  const used = usedThisTurn(t);
  const own = Object.keys(MOVE_ACTIONS).filter(a => !["crawl", "jump"].includes(a) && (a === "walk" || Number(speeds(t.actor)[a]) > 0));
  if (own.length < 2) return "";
  return own.map(a => `${MOVE_ACTIONS[a]} ${l.ended ? 0 : Math.max(0, tokenSpeed(t, [a]) + l.bonus - l.extra - used)}`).join(" / ");
}

/** A rider the user switched to, so the bar stays on it instead of its controlled mount. */
let showRider = null;

/** Which token the bar is about: on a rider's turn, its controlled mount. */
function subject() {
  const t = chosen();
  const mount = t ? mountOf(t) : null;
  return mount && showRider !== t.id && controlOf(mount) === "controlled" && mount.isOwner && isTurnOf(mount) ? mount : t;
}

function chosen() {
  if (!canvas?.scene || !activeCombat()) return null;
  if (game.user.isGM) {
    // The selected combatant token, else whoever's turn it is.
    const sel = canvas.tokens?.controlled?.map(o => o.document).find(t => inCombat(t));
    if (sel) return sel;
    const c = activeCombat();
    return c.combatant?.token && c.combatant.token.parent?.id === canvas.scene.id ? c.combatant.token : null;
  }
  const owned = canvas.scene.tokens.filter(t => t.isOwner && inCombat(t));
  const controlled = owned.find(t => t.object?.controlled);
  // The character before the companion that shares its turn.
  return controlled ?? owned.find(t => isTurnOf(t) && !companionInfo(t)) ?? owned.find(t => isTurnOf(t)) ?? owned[0] ?? null;
}

const btn = (fp, icon, text, title = "", cls = "") =>
  `<button type="button" class="${cls}" data-fp="${fp}" title="${esc(title)}"${cls === "fp-off" ? " disabled" : ""}><i class="${icon}"></i> ${esc(text)}</button>`;

export const renderPanel = () => log().guard("panel", () => {
  const t = enabled() ? subject() : null;
  if (!t || isDismissed(activeCombat())) {
    if (isPlanning()) stopPlanning(true);
    el?.remove(); el = null; return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "flight-plan-panel";
    document.body.append(el);
  }
  const plan = getPlan(t);
  const allWaypoints = plan?.legs.flatMap(l => l.waypoints) ?? [];
  const left = remainingFor(t, actionsOf(allWaypoints));
  const myTurn = isTurnOf(t);
  const prone = t.actor?.statuses?.has("prone");
  const standCost = standUpCost(speedFor(t.actor, ["walk"]), isAthlete(t.actor));
  const noSpeed = standCost === null;
  const constraint = constraintText(t);
  const planning = isPlanning(t);
  const next = plan && !planning ? nextLeg(t, plan.legs) : null;
  const choose = myTurn && prone && !!plan && !!t.getFlag(MODULE_ID, "proneChoice");
  // Spider Climb needs no check to climb.
  const spider = Array.from(t.actor?.items ?? []).some(i => NO_CLIMB_CHECK.items.some(n => n.toLowerCase() === i.name.toLowerCase()))
    || Array.from(t.actor?.appliedEffects ?? []).some(e => !e.disabled && NO_CLIMB_CHECK.effects.includes(e.name));
  const x = extraMoveOf(t);
  const ready = readyOf(t);
  const climbs = plan?.legs[0]?.waypoints.some(w => w.action === "swim" || (w.action === "climb" && !spider));
  const disengaged = isDisengaged(t);
  const reaction = reactionUsed(t);
  const override = getOverride(t);
  const blocked = cantOpportunityAttack(t);
  const hiding = hideOn() && isHidden(t);
  const hideDc = hiding ? hiddenState(t)?.dc : null;
  const cost = hideOn() ? costOfHide(t.actor) : "";

  let status = "";
  let buttons = "";
  if (game.user.isGM && !planning) {
    // GM: plan for NPCs (or anyone), step legs, adjust movement.
    const moved = movedLegs(t).length;
    if (plan) status = legCosts(t, plan.legs).map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`).join(" · ");
    if (plansAsProposal(t)) {
      const prop = getProposal(t);
      if (prop) status = prop.status === "sent" ? "Suggested path sent. Waiting for the player." : "Suggested path ready to send.";
      if (plan) status += ` Their own plan: ${legCosts(t, plan.legs).map(c => `${c ?? "?"} ft`).join(" · ")}.`;
      buttons += btn("plan", "fa-solid fa-route", prop ? "Edit suggestion" : "Suggest path", "Plan a path and send it to the player to accept.");
      if (prop && prop.status !== "sent") buttons += btn("send", "fa-solid fa-paper-plane", "Send to player", "", "fp-primary");
      if (prop) buttons += btn("withdraw", "fa-solid fa-trash", "Withdraw");
    } else {
      buttons += btn("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of this token's path.");
    }
    if (featureMovesOn()) {
      buttons += btn("extramove", "fa-solid fa-shoe-prints", "Extra move", "Give a move that uses no movement (Withdraw, Tactical Shift and the like).", x ? "fp-on" : "");
      if (!ready && plan && myTurn) buttons += btn("ready", "fa-solid fa-hourglass-start", "Ready move", "Ready action: hold the next leg for a trigger.");
    }
    if (moved) buttons += btn("gmback", "fa-solid fa-backward-step", "Back", "Undo this token's last leg this turn.");
    if (plan) buttons += btn("go", "fa-solid fa-forward-step", "Next", "Move along the next leg now.", "fp-primary");
    buttons += btn("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "This turn their movement provokes no Opportunity Attacks. Click again to remove.", disengaged ? "fp-on" : "");
    if (hideOn() && !hiding) buttons += btn("hide", "fa-solid fa-eye-slash", "Hide", `Hide (${cost}): check who can see them, then a Stealth card.`);
    if (hiding) {
      buttons += btn("found", "fa-solid fa-eye", "Found", "Hiding ends: an enemy found them.");
      buttons += btn("noise", "fa-solid fa-volume-high", "Made noise", "Hiding ends: a sound louder than a whisper.");
    }
    if (trackingOn()) {
      buttons += btn("reaction", "fa-solid fa-reply", "Reaction", reaction ? `Used (${reaction.what}). Click to give it back.` : "Mark their Reaction as used.", reaction ? "fp-on" : "");
    }
    buttons += btn("override", "fa-solid fa-unlock-keyhole", "Override", "Rule of cool: allow this plan, free move, no pauses, ignore terrain, set movement left.", override ? "fp-on" : "");
    if (effectsOn()) buttons += btn("effects", "fa-solid fa-hourglass-half", "Effects", "Block Reactions or Opportunity Attacks, change Speed, set Spirit Guardians.", blocked ? "fp-on" : "");
    buttons += btn("dash", "fa-solid fa-person-running", "Dash", "Add movement equal to the Speed you pick (Dash, Cunning Action and similar).");
    buttons += btn("plus", "fa-solid fa-plus", "5 ft", "Add 5 ft of movement.");
    buttons += btn("minus", "fa-solid fa-minus", "5 ft", "Remove 5 ft of movement.");
    if (!prone && !noSpeed) buttons += btn("drop", "fa-solid fa-person-falling", "Drop prone", "Free. Not at Speed 0.");
    if (prone && !noSpeed) buttons += btn("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half its Speed and removes Prone.");
    buttons += btn("compel", "fa-solid fa-hand-point-right", "Compel", "Make it move away, toward, in a direction or not at all, or switch that off.", constraint ? "fp-on" : "");
    buttons += btn("forced", "fa-solid fa-arrows-left-right", "Forced move", "Push, pull or move it. Uses no movement and provokes nothing.");
    buttons += btn("swap", "fa-solid fa-right-left", "Swap", "Swap places with a creature within 5 ft.");
    buttons += btn("teleport", "fa-solid fa-person-from-portal", "Teleport", "Click where it appears. Uses no movement and provokes nothing.");
    if (jumpingOn()) buttons += btn("jumpx", "fa-solid fa-up-long", "Jump x", "Multiply their jump distance until the turn ends.", (ledger(t).jumpMultiplier ?? 1) !== 1 ? "fp-on" : "");
    if (jumpingOn() && plan?.legs[0]?.waypoints.some(w => w.action === "jump")) buttons += btn("obstacle", "fa-solid fa-road-barrier", "Obstacle check", "DM option: DC 10 Strength (Athletics) to clear a low obstacle with a Long Jump.");
    if (climbs) buttons += btn("climb", "fa-solid fa-mountain", "Athletics check", "DM option: DC 15 Strength (Athletics) for a slippery climb or rough water.");
    if (plan) buttons += btn("clear", "fa-solid fa-xmark", "Clear");
  } else if (planning) {
    const s = summary();
    const first = s?.preview?.[0];
    status = "Click or tap the map to add points. To remove the last one: right-click, two-finger tap, Ctrl+click (Mac) or Backspace. Enter saves.";
    if (first?.over) status = `Leg 1 is longer than the ${left} ft left. The red part won't be reached this turn.`;
    if (first?.why && first.why !== "movement") status = `${first.why}. The red part won't be walked.`;
    if (s?.preview?.some(p => p?.blocked)) status = "A wall blocks the path. The token will stop at the wall.";
    if (s?.preview?.some(p => p?.wallAsk)) status = "Wall: ask the GM what is beyond.";
    if (first?.occupied) status = `Can't end in ${first.occupied}'s space.`;
    const fall = s?.preview?.find(p => p?.falls);
    if (fall) status = `Falls ${fall.falls} ft. ${status}`;
    const parts = s?.preview?.[s.current]?.marks?.join(", ");
    status = `Next point: ${nextElevation()} ft up (Shift+wheel or [ ]). ${parts ? `${parts}. ` : ""}${status}`;
    const noJump = cantJump(t, plannedProne());
    const choices = [...Object.entries(MOVE_ACTIONS).flatMap(([k, v]) => (k === "jump" && jumpingOn() ? Object.entries(JUMPS).map(([j, name]) => [`${j}jump`, name]) : [[k, v]])), ...teleportChoices(t)];
    const chosen = session.jump ? `${session.jump}jump` : session.teleport ? `tp:${session.teleport.id}` : session.action;
    const options = choices.map(([k, v]) => {
      const off = noJump && k.endsWith("jump");
      return `<option value="${k}"${chosen === k ? " selected" : ""}${off ? " disabled" : ""}>${v}${off ? ` (${noJump})` : ""}</option>`;
    }).join("");
    if (session.jump && jumpingOn()) status = `${limitText(t, session.jump)} ${status}`;
    buttons += `<select data-fp="action" title="How the next points are travelled"><option value="">Auto (walk or fly)</option>${options}</select>`;
    buttons += btn("lower", "fa-solid fa-arrow-down", "", "Next point 5 ft lower ( [ )");
    buttons += btn("raise", "fa-solid fa-arrow-up", "", "Next point 5 ft higher ( ] )");
    if (!noSpeed) {
      buttons += plannedProne()
        ? btn("standhere", "fa-solid fa-person-arrow-up-from-line", "Stand up here", `Costs ${standCost} ft.`)
        : btn("drophere", "fa-solid fa-person-falling", "Drop prone here", "Free. The path is a crawl from here.");
    }
    if (bringable()) buttons += btn("bring", "fa-solid fa-people-arrows", "Bring", "Take willing creatures along.");
    if (placing()) status = `Click where ${placing()} lands (within the allowed distance). ${status}`;
    buttons += btn("undo", "fa-solid fa-rotate-left", "Undo", "Remove the last point (or right-click, or Backspace).");
    buttons += btn("leg", "fa-solid fa-code-branch", "New leg", "Start the next move, for after your action (move, act, move).");
    buttons += btn("wipe", "fa-solid fa-eraser", "Start over");
    buttons += btn("done", "fa-solid fa-check", "Done", "Save the plan (or press Esc).", "fp-primary");
  } else {
    const moved = movedLegs(t).length;
    const total = moved + (plan?.legs.length ?? 0);
    if (plan) {
      const costs = legCosts(t, plan.legs);
      const parts = costs.map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`);
      status = `${moved ? `Moved ${moved} of ${total} legs. ` : ""}${parts.join(" · ")}`;
    } else status = moved ? `Moved ${moved} leg${moved > 1 ? "s" : ""} this turn.` : (myTurn ? "Your turn: plan your path" : "Plan your path before your turn");
    const prop = getProposal(t);
    if (prop?.status === "sent") {
      status = "The GM suggested a path (white on the map). " + status;
      buttons += btn("accept", "fa-solid fa-check", "Accept", "Make the GM's path your plan.", "fp-primary");
      buttons += btn("edit", "fa-solid fa-pen", "Edit", "Change the GM's path before using it.");
      buttons += btn("decline", "fa-solid fa-xmark", "Decline", "Keep your own plan.");
    }
    buttons += btn("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of your path.");
    if (myTurn && moved) buttons += btn("back", "fa-solid fa-backward-step", "Back", "Undo your last leg this turn and put it back in your plan.");
    if (plan && (myTurn || x)) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      buttons += btn("go", "fa-solid fa-forward-step", total > 1 ? `Next (${nextCost ?? "?"} ft)` : "Go", "Move along the next leg. Later legs wait for the next click.", "fp-primary");
    }
    if (plan && !myTurn && !x) {
      buttons += btn("arm", plan.armed ? "fa-solid fa-square-check" : "fa-regular fa-square", "Run on my turn",
        "Move the first leg automatically as soon as your turn starts. Later legs wait for Next.", plan.armed ? "fp-on" : "");
    }
    if (plan && !override?.allow && !override?.free) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      const refused = next?.why && next.why !== "movement";
      if (nextCost > left || refused) buttons += btn("ask", "fa-solid fa-hand", "Ask GM to allow", refused ? next.why : "Your path is longer than the movement left.");
    }
    if (choose) {
      status = `You are Prone. Stand up (${standCost ?? "-"} ft) or crawl? ${status}`;
      if (!noSpeed) buttons += btn("choosestand", "fa-solid fa-person-arrow-up-from-line", "Stand up, then move", "", "fp-primary");
      buttons += btn("choosecrawl", "fa-solid fa-person-praying", "Crawl");
    }
    if (myTurn && !prone && !noSpeed) buttons += btn("drop", "fa-solid fa-person-falling", "Drop prone", "Free. Not at Speed 0.");
    if (myTurn && !disengaged) buttons += btn("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "Take the Disengage action: your movement this turn provokes no Opportunity Attacks.");
    if (myTurn && hideOn() && !hiding) buttons += btn("hide", "fa-solid fa-eye-slash", `Hide (${cost})`, "Ask the GM to Hide: DC 15 Stealth.");
    if (featureMovesOn()) {
      if (myTurn && retreating(t.actor) && !ledger(t).retreatDash) buttons += btn("retreat", "fa-solid fa-person-running", "Dash (Bonus Action)", "Expeditious Retreat.");
      if (myTurn && !ready && plan) buttons += btn("ready", "fa-solid fa-hourglass-start", "Ready move", "Ready action: hold the next leg for a trigger.");
    }
    buttons += btn("extra", "fa-solid fa-person-running", "Extra movement", "Ask the GM for extra movement: amount, reason and how long.");
    if (myTurn && prone && !choose && standCost !== null && left >= standCost) {
      buttons += btn("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half your Speed and removes Prone.");
    }
    if (plan) buttons += btn("clear", "fa-solid fa-xmark", "Clear");
  }

  // Companions: the player's switch between character and companion, and the GM's mark.
  const others = planning ? [] : switchTargets(t);
  for (const [i, o] of others.entries()) buttons += btn(`switch${i}`, "fa-solid fa-paw", `Switch to ${label(o)}`, "It moves on this turn too.");
  const mate = companionInfo(t);
  if (game.user.isGM && !planning && companionsOn()) buttons += btn("companion", "fa-solid fa-paw", "Companion of...", "Mark this creature as a familiar, steed, beast or summoned creature.", mate ? "fp-on" : "");
  if (!game.user.isGM && !planning && gmRuns(activeCombat(), t)) {
    status = `Owner Incapacitated: the GM runs ${label(t)}. ${status}`;
    buttons = buttons.replace(/<button type="button" class="[^"]*" data-fp="(go|back|arm)"[\s\S]*?<\/button>/g, "");
  }

  // A wall nobody has answered, on the path being drawn or the next leg.
  const beyond = planning ? summary()?.preview?.find(p => p?.wallAsk)?.wallAsk : next?.wallAsk;
  if (beyond) {
    buttons += game.user.isGM
      ? btn("beyond", "fa-solid fa-dungeon", "What is beyond?", "Say what is beyond the wall on this path.")
      : btn("beyond", "fa-solid fa-dungeon", "Ask GM what is beyond", "The path reaches a wall. The GM says what is on the other side.");
  }

  if (!planning) {
    if (ready) buttons += btn("readied", "fa-solid fa-bolt", "Readied move now", `Trigger: ${ready.trigger}. Uses the Reaction.`, "fp-primary");
    if (x) buttons += btn("skipextra", "fa-solid fa-ban", "Skip extra move");
  }

  // Mounts. The rider of the token shown: itself, or the one steering this controlled mount.
  const steered = controlOf(t) === "controlled" ? ridersOf(t)[0] ?? null : null;
  const rider = mountOf(t) ? t : steered;
  if (mountsOn() && !planning) {
    const may = game.user.isGM || myTurn;
    if (rider && may) {
      const why = dismountBlock(rider);
      buttons += btn("dismount", "fa-solid fa-person-arrow-down-to-line", `Dismount now (${mountCost(speedFor(rider.actor, ["walk"]))} ft)`,
        why ?? "Then click a space within 5 ft.", why && !game.user.isGM ? "fp-off" : "");
    }
    if (!rider && may) {
      const near = rideable(t);
      const willing = near.filter(m => accepts(m, t) || game.user.isGM);
      if (willing.length) {
        const whys = willing.map(m => mountBlock(t, m));
        const why = whys.every(Boolean) ? whys[0] : null;
        buttons += btn("mount", "fa-solid fa-horse", why && !game.user.isGM ? `Mount: ${why}` : "Mount now",
          why ?? `Costs ${mountCost(speedFor(t.actor, ["walk"]))} ft.`, why && !game.user.isGM ? "fp-off" : "");
      }
      const unwilling = near.filter(m => !accepts(m, t));
      if (unwilling.length && !game.user.isGM) {
        const wait = unwilling.every(m => influenceWait(t, m)) ? influenceWait(t, unwilling[0]) : null;
        buttons += btn("influence", "fa-solid fa-comment", wait ? `Influence: wait ${wait}` : "Influence", "Urge it to accept you as a rider. Uses your Action.", wait ? "fp-off" : "");
      }
    }
    if (steered) {
      buttons = buttons.replace(/<button type="button" class="[^"]*" data-fp="hide"[\s\S]*?<\/button>/g, "");
      if (may && !ledger(t).mountDash) buttons += btn("mountdash", "fa-solid fa-person-running", "Mount Dash", "The mount takes the Dash action.");
    }
    if (game.user.isGM) buttons += btn("accepts", "fa-solid fa-horse-head", "Rider...", "Mark whether this creature accepts a rider.", t.actor?.getFlag?.(MODULE_ID, "mount")?.accepts ? "fp-on" : "");
  }
  if (mountsOn() && planning) {
    const point = lastPoint();
    if (point?.fpMount || mountable().length) buttons += btn("mounthere", "fa-solid fa-horse", "Mount here", `Mount at the last point (+${mountCost(speedFor(t.actor, ["walk"]))} ft).`, point?.fpMount ? "fp-on" : "");
    if (ridersOf(t).length) buttons += btn("dismounthere", "fa-solid fa-person-arrow-down-to-line", "Dismount here", "The mount stops at the last point and the rider gets off.", point?.fpDismount ? "fp-on" : "");
    if (point?.fpMount) status = `Mounts at the end (+${mountCost(speedFor(t.actor, ["walk"]))} ft). ${status}`;
    if (point?.fpDismount) status = `The rider dismounts at the end. ${status}`;
  }

  // Escape, Let go, Drag, Carry.
  const holds = planning ? [] : holdBar(t);
  for (const h of holds) buttons += btn(h.fp, h.icon, h.text, h.title, h.on ? "fp-on" : "");

  if (!planning) {
    const notes = [mate?.note ?? "", mountsOn() ? mountText(t) : "", x ? `${x.label}: ${x.feet} ft extra move` : "", ready ? `Readied move: ${ready.trigger}` : "",
      featureMovesOn() && hasted(t.actor) ? "Hasted: one extra action (Attack once, Dash, Disengage, Hide, Utilize)" : "", holdText(t), isHalted(t) ? "Halted: Speed 0 until the turn ends" : "", constraint, noSpeed && prone ? "Speed 0: can't stand up" : noSpeed ? "Speed 0" : "",
      next?.falls ? `Falls ${next.falls} ft` : "", next?.occupied ? `Can't end in ${next.occupied.name}'s space` : "",
      next?.why && next.why !== "movement" ? next.why : "", ...(next?.amber ?? [])].filter(Boolean);
    if (notes.length) status = `${notes.join(". ")}. ${status}`;
    if (next?.amber?.length && game.user.isGM && t.getFlag(MODULE_ID, "compelled")?.amber) {
      buttons += btn("amberok", "fa-solid fa-check", "Accept, don't warn again");
    }
  }
  const bySpeed = speedsLeft(t);

  buttons += btn("dismiss", "fa-solid fa-xmark", "", "Hide this bar.", "fp-dismiss");

  el.innerHTML = `
    <div class="fp-main">
      <span class="fp-name">${esc(label(t))}</span>
      <span class="fp-left"><b>${left}</b> ft left${bySpeed ? ` (${esc(bySpeed)})` : ""}${prone ? " · Prone" : ""}${disengaged ? " · Disengaged" : ""}${hiding ? ` · Hidden${Number.isFinite(hideDc) ? ` (DC ${hideDc})` : ""}` : ""}${reaction ? " · Reaction used" : ""}${blocked ? ` · ${esc(blocked)}` : ""}${override ? ` · <span title="${esc(describeOverride(override))}">GM override</span>` : ""}</span>
      <span class="fp-buttons">${buttons}</span>
    </div>
    ${status ? `<div class="fp-status">${esc(status)}</div>` : ""}`;
  addGrip(el);
  applyPos(el);
  el.append(reportBar({ source: "panel", kind: "panel", text: [`${label(t)}: ${left} ft left`, status], flags: { token: t.uuid, lastMove: t.getFlag(MODULE_ID, "lastMove"), plan } }));

  el.querySelector("select[data-fp=action]")?.addEventListener("change", ev => log().guard("panel.action", () => setAction(ev.target.value)));
  const on = (fp, fn) => el.querySelector(`[data-fp=${fp}]`)?.addEventListener("click", ev => log().guard(`panel.${fp}`, () => fn(ev)));
  on("dismiss", () => hideBar());
  on("plan", () => startPlanning(t, () => renderPanel()));
  on("undo", () => undoPoint());
  on("leg", () => newLeg());
  on("wipe", () => clearAll());
  on("done", () => stopPlanning(true));
  on("go", () => submit(t));
  on("arm", () => setArmed(t, !plan.armed));
  on("clear", () => clearPlan(t));
  on("back", () => requestBack(t));
  on("gmback", () => undoLastLeg(t));
  on("send", () => sendProposal(t));
  on("withdraw", () => withdrawProposal(t));
  on("accept", () => acceptProposal(t));
  on("decline", () => declineProposal(t));
  on("edit", async () => { await takeProposalForEdit(t); startPlanning(t, () => renderPanel()); });
  on("extra", () => requestExtraMovement(t));
  on("disengage", () => requestDisengage(t));
  on("reaction", () => toggleReaction(t));
  on("hide", () => requestHide(t));
  on("found", () => endHiding(t, "found"));
  on("noise", () => endHiding(t, "made a noise"));
  on("forced", () => openForcedMenu(t));
  on("swap", () => openSwapMenu(t));
  on("teleport", () => openTeleportMenu(t));
  on("bring", () => openBringMenu());
  for (const h of holds) on(h.fp, h.run);
  on("companion", () => openCompanionMenu(t));
  for (const [i, o] of others.entries()) on(`switch${i}`, () => {
    showRider = ridersOf(t).some(r => r.id === o.id) ? o.id : null;
    return switchTo(o);
  });
  on("mount", () => mountNow(t));
  on("dismount", () => dismountNow(rider));
  on("influence", () => influenceNow(t));
  on("mountdash", () => mountDashNow(t, actionsOf(allWaypoints)[0]));
  on("accepts", () => openAcceptMenu(t));
  on("mounthere", () => mountHere());
  on("dismounthere", () => dismountHere());
  on("override", () => openOverrideMenu(t));
  on("effects", () => openEffectsMenu(t));
  on("ask", () => askAllow(t));
  on("beyond", () => askBeyond(t, isPlanning() ? summary()?.preview?.find(p => p?.wallAsk)?.wallAsk : nextLeg(t, getPlan(t)?.legs)?.wallAsk));
  const ask = (type, what, extra = {}) => { if (sendToGM({ type, tokenUuid: t.uuid, ...extra }) !== "sent") ui.notifications.warn(`Flight Plan: no GM is online to apply ${what}.`); };
  on("stand", () => ask("standUp", "Stand up"));
  on("drop", () => ask("dropProne", "Drop prone"));
  on("lower", () => changeElevation(-canvas.grid.distance));
  on("raise", () => changeElevation(canvas.grid.distance));
  on("drophere", () => setProne("drop"));
  on("standhere", () => setProne("stand"));
  on("choosestand", async () => {
    const legs = foundry.utils.deepClone(plan.legs);
    legs[0].waypoints[0].fpBefore = "stand";
    await savePlan(t, legs);
    await t.unsetFlag(MODULE_ID, "proneChoice");
  });
  on("choosecrawl", () => t.unsetFlag(MODULE_ID, "proneChoice"));
  on("compel", () => openCompelMenu(t));
  on("jumpx", () => openJumpMultiplier(t));
  on("obstacle", () => postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 10, title: "Low obstacle", reason: "No taller than a quarter of the jump. On a failure the creature hits it (DM option).", purpose: "obstacle" }));
  on("climb", () => postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 15, title: "Climb or swim", reason: "Slippery climb or rough water (DM option).", purpose: "climb" }));
  on("amberok", async () => {
    await t.setFlag(MODULE_ID, "compelled", { ...t.getFlag(MODULE_ID, "compelled"), kind: "note" });
    record("override", { token: t.uuid, who: game.user.name, what: "Suggestion warnings off" });
  });
  on("dash", () => dashButton(t, actionsOf(allWaypoints)));
  on("retreat", () => onRetreat(t));
  on("extramove", () => openExtraMenu(t));
  on("ready", () => readyMove(t));
  on("readied", () => requestReadied(t));
  on("skipextra", () => skipExtra(t));
  on("plus", () => adjust(t, 5, "+5 ft"));
  on("minus", () => adjust(t, -5, "-5 ft"));
});

/** Hide the bar. A path being planned is saved first. */
export async function hideBar() {
  const combat = activeCombat();
  if (!combat) return;
  if (isPlanning()) await stopPlanning(true);
  await dismiss(combat);
  renderPanel();
  const until = game.user.isGM ? "the next NPC turn" : "your next turn";
  ui.notifications.info(`Flight Plan: bar hidden until ${until}. Shift+F shows it (or your key in Configure Controls).`);
}

export async function showBar() {
  await restore();
  renderPanel();
}

/**
 * The "Show or hide the bar" key. Returns false when there is no bar to act on, so the key is not consumed.
 * Must answer at once, so the work runs on its own under the logger.
 */
export function onToggleKey() {
  const combat = activeCombat();
  if (!enabled() || !combat) return false;
  if (isDismissed(combat)) { log().guard("bar show", showBar); return true; }
  if (!subject()) return false;
  log().guard("bar hide", hideBar);
  return true;
}

async function adjust(tokenDoc, bonus, note) {
  await updateLedger(tokenDoc, { bonus, note });
  record("ledger.adjust", { token: tokenDoc.uuid, bonus, note });
}
