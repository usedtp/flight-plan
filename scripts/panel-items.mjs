/** The bar's buttons for the creature shown: which ones, their labels and the status line. */
import { aimInfo } from "./creatures.mjs";
import { NPC_LINE2 } from "./unseen.mjs";
import { canSee } from "./sight.mjs";
import { aimMark, npcAim } from "./npc.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat, extraMoveOf, isTurnOf, label, ledger, remainingFor, speedFor, actionsOf } from "./tokens.mjs";

import { companionInfo, companionsOn, gmRuns } from "./companion-core.mjs";
import { getPlan } from "./plan.mjs";
import { isPlanning, legCosts, nextElevation, nextLeg, plannedProne, session, summary, endSquare, bringable, placing, howChoices, howNow, oaWarning, goalState } from "./planner.mjs";
import { litText } from "./goals.mjs";
import { DASH_GOALS } from "./goal-core.mjs";
import { avoidFor } from "./avoid.mjs";
import { constraintText } from "./constraints.mjs";
import { isDisengaged } from "./disengage.mjs";
import { movedLegs } from "./requests.mjs";
import { reactionUsed, trackingOn } from "./reaction.mjs";
import { getOverride } from "./override.mjs";
import { cantOpportunityAttack, effectsOn } from "./blocks.mjs";
import { holdBar } from "./hold-bar.mjs";
import { holdText } from "./grapple.mjs";
import { cantJump, standCostOf, jumpingOn, limitText } from "./jump.mjs";
import { isHalted } from "./strikes.mjs";
import { NO_CLIMB_CHECK } from "./movement-traits.mjs";
import { featureMovesOn, hasted, retreating } from "./spells.mjs";
import { getRequest, needsApproval } from "./approval.mjs";
import { accepts, controlOf, dismountBlock, influenceWait, mountBlock, mountOf, mountText, mountsOn, rideable, ridersOf } from "./mounts.mjs";
import { mountCost } from "./mounts-core.mjs";
import { lastPoint, mountable } from "./planner.mjs";
import { readyOf } from "./extra.mjs";
import { triggerWords } from "./ready-core.mjs";
import { readiedView } from "./ready-panel.mjs";
import { masteryLine } from "./abilities-core.mjs";
import { costOfHide, hiddenState, hideOn, isHidden } from "./hide.mjs";
import { getProposal, plansAsProposal } from "./proposals.mjs";
import { esc, speedsLeft } from "./panel-state.mjs";
import { btn } from "./panel-cards.mjs";

/** The bar's buttons and status line for this creature, and what the rest of the bar needs to draw and wire them. */
export function barItems(t) {
  const plan = getPlan(t);
  const allWaypoints = plan?.legs.flatMap(l => l.waypoints) ?? [];
  const left = remainingFor(t, actionsOf(allWaypoints));
  const myTurn = isTurnOf(t);
  const prone = t.actor?.statuses?.has("prone");
  const standCost = standCostOf(t.actor);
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
  const dashes = ledger(t).dashes ?? [];
  const request = getRequest(t);
  const asks = !game.user.isGM && needsApproval();

  let status = "";
  let items = [];
  const addButton = (fp, icon, text, title = "", cls = "") => items.push({ fp, html: btn(fp, icon, text, title, cls) });
  if (game.user.isGM && !planning) {
    // GM: plan for NPCs (or anyone), step legs, adjust movement.
    const moved = movedLegs(t).length;
    if (plan) status = legCosts(t, plan.legs).map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`).join(" · ");
    if (plansAsProposal(t)) {
      const prop = getProposal(t);
      if (prop) status = prop.status === "sent" ? "Suggested path sent. Waiting for the player." : "Suggested path ready to send.";
      if (plan) status += ` Their own plan: ${legCosts(t, plan.legs).map(c => `${c ?? "?"} ft`).join(" · ")}.`;
      addButton("plan", "fa-solid fa-route", prop ? "Edit suggestion" : "Suggest path", "Plan a path and send it to the player to accept.");
      if (prop && prop.status !== "sent") addButton("send", "fa-solid fa-paper-plane", "Send to player", "", "fp-primary");
      if (prop) addButton("withdraw", "fa-solid fa-trash", "Withdraw");
    } else {
      addButton("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of this token's path.");
    }
    if (featureMovesOn()) {
      addButton("extramove", "fa-solid fa-shoe-prints", "Give a move", "Give a move that uses no movement (Withdraw, Tactical Shift and the like).", x ? "fp-on" : "");
    }
    if (moved) addButton("gmback", "fa-solid fa-backward-step", "Undo leg", "Undo this token's last leg this turn.");
    if (plan) addButton("go", "fa-solid fa-forward-step", "Next", "Move along the next leg now.", "fp-primary");
    addButton("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "This turn their movement provokes no Opportunity Attacks. Click again to remove.", disengaged ? "fp-on" : "");
    if (hideOn() && !hiding) addButton("hide", "fa-solid fa-eye-slash", "Hide", `Hide (${cost}): check who can see them, then a Stealth card.`);
    if (hiding) {
      addButton("found", "fa-solid fa-eye", "Found", "Hiding ends: an enemy found them.");
      addButton("noise", "fa-solid fa-volume-high", "Made noise", "Hiding ends: a sound louder than a whisper.");
    }
    if (trackingOn()) {
      addButton("reaction", "fa-solid fa-reply", reaction ? "Reaction: used" : "Reaction: free", reaction ? `Used (${reaction.what}). Click to give it back.` : "Mark their Reaction as used.", reaction ? "fp-on" : "");
    }
    addButton("override", "fa-solid fa-unlock-keyhole", "Override", "Rule of cool: allow this plan, free move, no pauses, ignore terrain, set movement left.", override ? "fp-on" : "");
    if (effectsOn()) addButton("effects", "fa-solid fa-hourglass-half", "Effects", "Block Reactions or Opportunity Attacks, change Speed, set Spirit Guardians.", blocked ? "fp-on" : "");
    addButton("dash", "fa-solid fa-person-running", "Dash", "Add movement equal to the Speed you pick (Dash, Cunning Action and similar).");
    addButton("plus", "fa-solid fa-plus", "5 ft", "Add 5 ft of movement.");
    addButton("minus", "fa-solid fa-minus", "5 ft", "Remove 5 ft of movement.");
    if (!prone && !noSpeed) addButton("drop", "fa-solid fa-person-falling", "Drop prone", "Free. Not at Speed 0.");
    if (prone && !noSpeed) addButton("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half its Speed and removes Prone.");
    addButton("compel", "fa-solid fa-hand-point-right", "Compel", "Make it move away, toward, in a direction or not at all, or switch that off.", constraint ? "fp-on" : "");
    addButton("forced", "fa-solid fa-arrows-left-right", "Forced move", "Push, pull or move it. Uses no movement and provokes nothing.");
    addButton("swap", "fa-solid fa-right-left", "Swap", "Swap places with a creature within 5 ft.");
    addButton("teleport", "fa-solid fa-person-from-portal", "Teleport", "Click where it appears. Uses no movement and provokes nothing.");
    if (jumpingOn()) addButton("jumpx", "fa-solid fa-up-long", "Jump multiplier", "Multiply their jump distance until the turn ends.", (ledger(t).jumpMultiplier ?? 1) !== 1 ? "fp-on" : "");
    if (jumpingOn() && plan?.legs[0]?.waypoints.some(w => w.action === "jump")) addButton("obstacle", "fa-solid fa-road-barrier", "Obstacle check", "DM option: DC 10 Strength (Athletics) to clear a low obstacle with a Long Jump.");
    if (climbs) addButton("climb", "fa-solid fa-mountain", "Athletics check", "DM option: DC 15 Strength (Athletics) for a slippery climb or rough water.");
    if (plan) addButton("clear", "fa-solid fa-trash", "Delete path", "Delete the saved path.");
  } else if (planning) {
    const s = summary();
    const first = s?.preview?.[0];
    status = "Click a square: end square. Click it again or Set waypoint to lock it. Right-click or Backspace: Undo. Enter: Apply.";
    if (first?.over) status = `Leg 1 is longer than the ${left} ft left. The red part won't be reached this turn.`;
    if (first?.why && first.why !== "movement") status = `${first.why}. The red part won't be walked.`;
    if (s?.preview?.some(p => p?.blocked)) status = "A wall blocks the path. The token will stop at the wall.";
    if (s?.preview?.some(p => p?.wallAsk)) status = "Wall: ask the GM what is beyond.";
    if (first?.occupied) status = `Can't end in ${first.occupied}'s space.`;
    const fall = s?.preview?.find(p => p?.falls);
    if (fall) status = `Falls ${fall.falls} ft. ${status}`;
    const parts = s?.preview?.[s.current]?.marks?.join(", ");
    status = `Press Apply before you select another token. Next point: ${nextElevation()} ft up (Shift+wheel or [ ]). ${parts ? `${parts}. ` : ""}${status}`;
    const noJump = cantJump(t, plannedProne());
    if (session.jump && jumpingOn()) status = `${limitText(t, session.jump)} ${status}`;
    // 17g.1 How row: only what this creature has.
    const picked = howNow();
    for (const [value, text, off] of howChoices(t, { jumping: jumpingOn(), noJump })) {
      const on = value !== "other" && picked === value;
      const title = value === "other" ? "Send the GM a note on how you move, with the route." : off ? `Not now: ${off}` : `The next points: ${text}`;
      items.push({ fp: "how", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="how" data-how="${esc(value)}" aria-pressed="${on}" title="${esc(title)}"${off ? " disabled" : ""}>${esc(text)}${value === "other" && session.note ? " (note)" : ""}</button>` });
    }
    addButton("lower", "fa-solid fa-arrow-down", "", "Next point 5 ft lower ( [ )");
    addButton("raise", "fa-solid fa-arrow-up", "", "Next point 5 ft higher ( ] )");
    if (!noSpeed) {
      if (plannedProne()) addButton("standhere", "fa-solid fa-person-arrow-up-from-line", "Stand up here", `Costs ${standCost} ft.`);
      else addButton("drophere", "fa-solid fa-person-falling", "Drop prone here", "Free. The path is a crawl from here.");
    }
    // 17g.3 Avoid row: only what this creature has, each with its cost. The use is spent on the sheet.
    for (const a of avoidFor(t)) {
      if (a.id === "disengage" && session.goal === "retreat") continue; // 05 22.4: the Retreat card has it
      const on = session.avoid?.id === a.id || (a.kind === "teleport" && howNow() === a.how) || (a.kind === "fly" && howNow() === "fly");
      items.push({ fp: "avoid", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="avoid" data-avoid="${esc(a.id)}" aria-pressed="${on}" title="${esc(`${a.cost}. Spend it on the sheet; Flight Plan does not.`)}">${esc(a.label)} <small>${esc(a.cost)}</small></button>` });
    }
    // 17i: which weapon or spell, which creature, Dash; then the lit squares.
    const g = goalState();
    if (g?.rule) {
      for (const u of g.uses) {
        const on = g.pick.use === u.id;
        const range = u.line2 ?? (u.melee && g.id === "next" ? `${u.reach} ft reach` : u.normal ? `${u.normal}${u.long > u.normal ? `/${u.long}` : ""} ft` : "");
        // 05 29.1: in the attack goals a mastered weapon says what its mastery does.
        const line = g.id === "attack" || g.id === "baAttack" ? masteryOf(t.actor, u.id) : null;
        items.push({ fp: "use", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="use" data-use="${esc(u.id)}" aria-pressed="${on}" title="${esc(`Light the squares for ${u.name}${range ? ` (${range})` : ""}.`)}">${esc(u.name)}${range ? ` <small>${esc(range)}</small>` : ""}${line ? `<small class="fp-l3">${esc(line)}</small>` : ""}</button>` });
      }
      if (DASH_GOALS.includes(g.id)) {
        items.push({ fp: "goaldash", html: `<button type="button" class="${g.pick.dash ? "fp-on" : ""}" data-fp="goaldash" aria-pressed="${g.pick.dash}" title="Light squares you could reach with a Dash too. Take the Dash on its own button or the sheet.">Dash</button>` });
      }
      const suggested = npcAim(t, g.id); // 05f 30.16: the GM's suggested target for the NPC
      for (const tk of g.when === "ready" ? [] : g.targets) { // 05 23.1: the trigger picks the creature
        const on = g.pick.target === tk.id;
        const info = aimInfo(t, tk.id, { goal: g.id, useId: g.pick.use });
        const sug = aimMark(suggested, tk.id);
        info.line2 = [info.line2, sug?.line].filter(Boolean).join(" · ");
        // 05f 30.12: a character the GM's NPC can't see is still offered.
        if (game.user.isGM && t.actor?.type === "npc" && tk.actor?.type === "character" && canSee(t, tk) === false) info.line2 = [info.line2, NPC_LINE2].filter(Boolean).join(" · ");
        // 0.71.0: one button picks the creature; no target mark while planning (every user sees one), it is targeted when the attack is used.
        const tip = g.rule.target === "enemy" ? `Attack ${tk.name}: lights the squares to attack it from. It becomes your target when you use the attack; nobody sees a mark before. Press again to unpick.` : `The goal is about ${tk.name}.`;
        items.push({ fp: "aim", html: `<span class="fp-aim"><button type="button" class="${on ? "fp-on" : ""}" data-fp="aim" data-token="${tk.id}" aria-pressed="${on}" title="${esc(tip)}">${info.img ? `<img src="${esc(info.img)}" alt="">` : ""}${esc(tk.name)}</button>${sug?.mark ?? ""}`
          + `${info.line2 ? `<small class="fp-l3">${esc(info.line2)}</small>` : ""}</span>` });
      }
      let ask = "";
      if (g.rule.use && !g.uses.length) ask = g.id === "next" ? "No melee weapon or touch spell to use. " : "No ranged weapon or spell to use. ";
      else if (g.rule.use && !g.pick.use) ask = "Pick the weapon or spell (With). ";
      else if (g.unseen && !g.unseen.npc) ask = "Click a lit square to attack it, then Apply. ";
      else if (g.rule.target && !g.pick.target && g.when !== "ready") ask = g.targets.length ? "Pick the creature (Target). " : "No creature you can see in the combat. ";
      status = `${ask || `${litText(g.lit)} `}${status}`;
    } else if (g?.id === "healing" && g.lit) status = `${litText(g.lit)} ${status}`; // 0.48.0: squares in reach of the ally
    // 17g.2 the warning, and what removed it.
    const warn = oaWarning();
    if (warn.text) status = `${warn.text} ${status}`;
    else if (warn.why && s?.preview?.some(p => p?.marks?.length)) status = `No Opportunity Attacks: ${warn.why}. ${status}`;
    if (session.note) status = `Note for the GM: ${session.note}. ${status}`;
    // A spot on your own square adds no path point (backlog: Wand of Web): say so, and ask for no click.
    const stay = session.area && session.aoe.spot !== null && session.area.shown && !session.area.shown.moved;
    if (stay) status = `Stay where you are and use ${session.area.spell.name}. ${status}`;
    else if ((session.area && session.aoe.spot !== null) || ((session.held || (session.aid && session.goal !== "summon")) && session.lit?.length)) status = `Click the lit square to stand there, then Apply. ${status}`;
    if (bringable()) addButton("bring", "fa-solid fa-people-arrows", "Bring", "Take willing creatures along.");
    if (placing()) status = `Click where ${placing()} lands (within the allowed distance). ${status}`;
    if (endSquare()) addButton("setpoint", "fa-solid fa-location-dot", "Set waypoint", "Lock the end square (or click it again). The next click goes on from it.");
    addButton("undo", "fa-solid fa-rotate-left", "Undo", "Remove the end square, or the last waypoint (right-click, two-finger tap, Ctrl+click on a Mac, or Backspace).");
    addButton("leg", "fa-solid fa-code-branch", "New leg", "Start the next move, for after your action (move, act, move).");
    addButton("wipe", "fa-solid fa-eraser", "Start over");
    addButton("apply", "fa-solid fa-check", "Apply", "Save the path (or press Enter or Esc).", "fp-primary");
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
      addButton("accept", "fa-solid fa-check", "Accept", "Make the GM's path your plan.", "fp-primary");
      addButton("edit", "fa-solid fa-pen", "Edit", "Change the GM's path before using it.");
      addButton("decline", "fa-solid fa-xmark", "Decline", "Keep your own plan.");
    }
    addButton("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of your path.");
    if (myTurn && moved) addButton("back", "fa-solid fa-backward-step", "Undo leg", "Undo your last leg this turn and put it back in your plan.");
    if (request) {
      // 17b.1: the route waits for the GM.
      status = `Waiting for the GM to approve your route. ${status}`;
      addButton("takeback", "fa-solid fa-hand-holding", "Take it back", "Withdraw the route you sent to the GM.");
    } else if (plan && (myTurn || x)) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      if (asks) addButton("go", "fa-solid fa-paper-plane", `Send to GM (${nextCost ?? "?"} ft)`, "The GM approves the next leg, then it moves. Later legs wait for the next click.", "fp-primary");
      else addButton("go", "fa-solid fa-forward-step", total > 1 ? `Next (${nextCost ?? "?"} ft)` : "Go", "Move along the next leg. Later legs wait for the next click.", "fp-primary");
    }
    if (plan && !myTurn && !x && !request) {
      addButton("arm", plan.armed ? "fa-solid fa-square-check" : "fa-regular fa-square", asks ? "Send on my turn" : "Run on my turn",
        asks ? "Send the first leg to the GM as soon as your turn starts." : "Move the first leg automatically as soon as your turn starts. Later legs wait for Next.", plan.armed ? "fp-on" : "");
    }
    if (plan && !override?.allow && !override?.free) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      const refused = next?.why && next.why !== "movement";
      if (nextCost > left || refused) addButton("ask", "fa-solid fa-hand", "Ask GM to allow", refused ? next.why : "Your path is longer than the movement left.");
    }
    if (choose) {
      status = `You are Prone. Stand up (${standCost ?? "-"} ft) or crawl? ${status}`;
      if (!noSpeed) addButton("choosestand", "fa-solid fa-person-arrow-up-from-line", "Stand up, then move", "", "fp-primary");
      addButton("choosecrawl", "fa-solid fa-person-praying", "Crawl");
    }
    if (myTurn && !prone && !noSpeed) addButton("drop", "fa-solid fa-person-falling", "Drop prone", "Free. Not at Speed 0.");
    if (myTurn) addButton("dash", "fa-solid fa-person-running", "Dash", "Take the Dash action: your Speed is added now. Using Dash on your sheet as well does not add it twice.");
    if (myTurn && !disengaged) addButton("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "Take the Disengage action: your movement this turn provokes no Opportunity Attacks.");
    if (myTurn && hideOn() && !hiding) addButton("hide", "fa-solid fa-eye-slash", `Hide (${cost})`, "Ask the GM to Hide: DC 15 Stealth.");
    if (featureMovesOn()) {
      if (myTurn && retreating(t.actor) && !ledger(t).retreatDash) addButton("retreat", "fa-solid fa-person-running", "Dash (Bonus Action)", "Expeditious Retreat.");
    }
    addButton("extra", "fa-solid fa-person-running", "More movement", "Ask the GM for extra movement: amount, reason and how long.");
    if (myTurn && prone && !choose && standCost !== null && left >= standCost) {
      addButton("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half your Speed and removes Prone.");
    }
    if (plan) addButton("clear", "fa-solid fa-trash", "Delete path", "Delete the saved path.");
  }

  // Companions: the GM's mark. Changing creature is the picker at the top (17h).
  const mate = companionInfo(t);
  if (game.user.isGM && !planning && companionsOn()) addButton("companion", "fa-solid fa-paw", "Companion of...", "Mark this creature as a familiar, steed, beast or summoned creature.", mate ? "fp-on" : "");
  if (!game.user.isGM && !planning && gmRuns(activeCombat(), t)) {
    status = `Owner Incapacitated: the GM runs ${label(t)}. ${status}`;
    items = items.filter(i => !["go", "back", "arm"].includes(i.fp));
  }

  // A wall nobody has answered, on the path being drawn or the next leg.
  const beyond = planning ? summary()?.preview?.find(p => p?.wallAsk)?.wallAsk : next?.wallAsk;
  if (beyond) {
    if (game.user.isGM) addButton("beyond", "fa-solid fa-dungeon", "What is beyond?", "Say what is beyond the wall on this path.");
    else addButton("beyond", "fa-solid fa-dungeon", "Ask GM what is beyond", "The path reaches a wall. The GM says what is on the other side.");
  }

  if (!planning && dashes.length && (game.user.isGM || myTurn)) {
    addButton("undash", "fa-solid fa-rotate-left", "Remove Dash", `Take back the last Dash (${dashes.at(-1).feet} ft).`);
  }
  if (!planning) {
    // With its own line (05 25.3) the line holds the Now button.
    if (ready && readiedView() === "mark") addButton("readied", "fa-solid fa-bolt", `Readied ${ready.label} now`, `Trigger: ${triggerWords(ready.trigger)}. Uses the Reaction.`, "fp-primary");
    if (x) addButton("skipextra", "fa-solid fa-ban", "Skip extra move");
  }

  // Mounts. The rider of the token shown: itself, or the one steering this controlled mount.
  const steered = controlOf(t) === "controlled" ? ridersOf(t)[0] ?? null : null;
  const rider = mountOf(t) ? t : steered;
  if (mountsOn() && !planning) {
    const may = game.user.isGM || myTurn;
    if (rider && may) {
      const why = dismountBlock(rider);
      addButton("dismount", "fa-solid fa-person-arrow-down-to-line", `Dismount now (${mountCost(speedFor(rider.actor, ["walk"]))} ft)`,
        why ?? "Then click a space within 5 ft.", why && !game.user.isGM ? "fp-off" : "");
    }
    if (!rider && may) {
      const near = rideable(t);
      const willing = near.filter(m => accepts(m, t) || game.user.isGM);
      if (willing.length) {
        const whys = willing.map(m => mountBlock(t, m));
        const why = whys.every(Boolean) ? whys[0] : null;
        addButton("mount", "fa-solid fa-horse", why && !game.user.isGM ? `Mount: ${why}` : "Mount now",
          why ?? `Costs ${mountCost(speedFor(t.actor, ["walk"]))} ft.`, why && !game.user.isGM ? "fp-off" : "");
      }
      const unwilling = near.filter(m => !accepts(m, t));
      if (unwilling.length && !game.user.isGM) {
        const wait = unwilling.every(m => influenceWait(t, m)) ? influenceWait(t, unwilling[0]) : null;
        addButton("influence", "fa-solid fa-comment", wait ? `Influence: wait ${wait}` : "Influence", "Urge it to accept you as a rider. Uses your Action.", wait ? "fp-off" : "");
      }
    }
    if (steered) {
      items = items.filter(i => i.fp !== "hide");
      if (may && !ledger(t).mountDash) addButton("mountdash", "fa-solid fa-person-running", "Mount Dash", "The mount takes the Dash action.");
    }
    if (game.user.isGM) addButton("accepts", "fa-solid fa-horse-head", "Rider...", "Mark whether this creature accepts a rider.", t.actor?.getFlag?.(MODULE_ID, "mount")?.accepts ? "fp-on" : "");
  }
  if (mountsOn() && planning) {
    const point = lastPoint();
    if (point?.fpMount || mountable().length) addButton("mounthere", "fa-solid fa-horse", "Mount here", `Mount at the last point (+${mountCost(speedFor(t.actor, ["walk"]))} ft).`, point?.fpMount ? "fp-on" : "");
    if (ridersOf(t).length) addButton("dismounthere", "fa-solid fa-person-arrow-down-to-line", "Dismount here", "The mount stops at the last point and the rider gets off.", point?.fpDismount ? "fp-on" : "");
    if (point?.fpMount) status = `Mounts at the end (+${mountCost(speedFor(t.actor, ["walk"]))} ft). ${status}`;
    if (point?.fpDismount) status = `The rider dismounts at the end. ${status}`;
  }

  // Escape, Let go, Drag, Carry.
  const holds = planning ? [] : holdBar(t);
  for (const h of holds) items.push({ fp: h.fp, place: h.place, html: btn(h.fp, h.icon, h.text, h.title, h.on ? "fp-on" : "") });

  if (!planning) {
    const notes = [mate?.note ?? "", mountsOn() ? mountText(t) : "", x ? `${x.label}: ${x.feet} ft extra move` : "",
      featureMovesOn() && hasted(t.actor) ? "Hasted: one extra action (Attack once, Dash, Disengage, Hide, Utilize)" : "", holdText(t), isHalted(t) ? "Halted: Speed 0 until the turn ends" : "", constraint, noSpeed && prone ? "Speed 0: can't stand up" : noSpeed ? "Speed 0" : "",
      next?.falls ? `Falls ${next.falls} ft` : "", next?.occupied ? `Can't end in ${next.occupied.name}'s space` : "",
      next?.why && next.why !== "movement" ? next.why : "", ...(next?.amber ?? [])].filter(Boolean);
    if (notes.length) status = `${notes.join(". ")}. ${status}`;
    if (next?.amber?.length && game.user.isGM && t.getFlag(MODULE_ID, "compelled")?.amber) {
      addButton("amberok", "fa-solid fa-check", "Accept, don't warn again");
    }
  }
  const bySpeed = speedsLeft(t);

  addButton("dismiss", "fa-solid fa-xmark", "", "Hide this bar.", "fp-dismiss");
  return { plan, allWaypoints, left, prone, planning, disengaged, reaction, override, blocked, hiding, hideDc, dashes, status, items, rider, holds, bySpeed };
}

/** The mastery words for a weapon the creature has (05 29.1), or null. */
function masteryOf(actor, id) {
  const i = Array.from(actor?.items ?? []).find(x => x.id === id);
  if (i?.type !== "weapon") return null;
  return masteryLine({ name: i.name, mastery: i.system?.mastery, baseItem: i.system?.type?.baseItem }, actor.system?.traits?.weaponProf?.mastery?.value ?? []);
}
