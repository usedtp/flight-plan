/** The goal's cards on the bar (05b 18.0): HTML only, no listeners. */


import { stillLevel2, stillLevel3 } from "./coach-core.mjs";
import { GROUPS, level3, readyAllowed, readyWarnings, stepsFor, whenOpen, whenRows, RETREAT_TOGGLES } from "./goal-tree.mjs";
import { esc } from "./panel-state.mjs";
import { unseenLevel2, unseenRows } from "./unseen.mjs";

/**
 * The goal's cards (05b 18.0): finished levels fold into one line, then level 2 and level 3 as cards. Each card has a
 * blue pill heading; choices are full-width rows (name, then a small grey line 2); one picked choice per level has a
 * yellow outline; magic items have a blue outline; nothing is greyed. The steps follow.
 */
export function goalCards(goal, summary, state, left = null) {
  const group = GROUPS.find(g => g.id === goal.group);
  // 05f 30.12: a creature you can't see (an NPC's pick keeps the usual cards).
  const gone = state?.unseen && !state.unseen.npc ? state.unseen : null;
  const rowsFor = id => stillLevel3(goal.id, id, summary, left);
  const all = summary ? stillLevel2(goal.id, summary, left) : [];
  const choices = gone ? unseenLevel2(gone.token, gone.target, all, rowsFor) : all;
  const pickedChoice = choices.find(c => c.id === state?.choice) ?? null;
  // 05 22.7: a level card shows only while it has no pick. Retreat's two toggles keep their card (05 22.4).
  const toggles = goal.id === "retreat" && (!state?.choice || state.choice === "disengageDash" || RETREAT_TOGGLES.includes(state.choice));
  const choiceLabel = state?.choice === "disengageDash" && goal.id === "retreat" ? "Disengage and Dash" : pickedChoice?.label;
  const fold = [group?.label, goal.label, choiceLabel, state?.pick?.card].filter(Boolean).map(esc).join(" › ");
  const isOn = id => id === state?.choice || (state?.choice === "disengageDash" && RETREAT_TOGGLES.includes(id));
  const row = (fp, data, r, on) => `<button type="button" class="fp-opt${on ? " fp-on" : ""}${r.item ? " fp-item" : ""}" data-fp="${fp}" ${data} aria-pressed="${on}">`
    + `<span class="fp-l1">${esc(r.label ?? r.name)}</span>${r.line2 ? `<small class="fp-l2">${esc(r.line2)}</small>` : ""}</button>${on && r.warning ? `<div class="fp-warn">${esc(r.warning)}</div>` : ""}`;
  let cards = "";
  if (choices.length && (!pickedChoice || toggles)) cards += `<div class="fp-card"><span class="fp-pill">${esc(goal.label)}</span>${choices.map(c => row("choice", `data-choice="${esc(c.id)}"`, c, isOn(c.id))).join("")}</div>`;
  if (pickedChoice && !["baAttack", "special"].includes(goal.id) && !state?.pick?.card) {
    const rows = gone ? unseenRows(gone.token, gone.target, pickedChoice.id, rowsFor(pickedChoice.id)) : rowsFor(pickedChoice.id);
    if (rows.length) {
      let when = "";
      const body = rows.map(r => { const head = r.when !== when ? `<div class="fp-when">${esc(r.when)}</div>` : ""; when = r.when; return head + row("card", `data-card="${esc(r.name)}"`, r, r.name === state?.pick?.card); }).join("");
      cards += `<div class="fp-card"><span class="fp-pill">${esc(pickedChoice.label)}</span>${body}</div>`;
    }
  }
  const spell = summary?.spells.find(x => x.name === state?.pick?.card) ?? null;
  if (state?.unseen?.kind) cards += squareCard(state.unseen);
  if (state?.area) cards += aoeCard(state.area, row);
  if (state?.sight && state.when !== "ready") cards += sightCard(state.sight, row);
  if (state?.hinder) cards += hinderCard(state.hinder, row);
  if (state?.assist) cards += assistCard(state.assist, row);
  if (state?.away) cards += awayCard(state.away, row);
  if (state?.explore) cards += exploreCard(state.explore, row);
  if (goal.id === "help" && summary?.tagTeam?.length) {
    cards += `<div class="fp-card"><span class="fp-pill">Tag Team: swap places</span>${summary.tagTeam.map(a => row("tagteam", `data-token="${esc(a.id)}"`, { name: a.name, line2: "Swap places, no Opportunity Attack" }, false)).join("")}</div>`;
  }
  if (!gone) cards += whenCard(goal, summary, state, choices.length > 0 && !pickedChoice, row);
  let steps = stepsFor(goal.id, state?.choice ?? null, spell, { ...summary, flank: !!state?.flank });
  if (state?.when === "ready" || gone) steps = steps.filter(x => x.id !== "who" && x.id !== "targets");
  // 05f 30.12: once the weapon or spell is picked for a creature you can't see, the square (or Apply) is all there is.
  const aimed = gone && (state.pick?.card || state.pick?.use);
  const next = aimed || (choices.length && !pickedChoice && steps[0]?.id === "targets") ? null : nextStep(steps, state); // the open card is the next thing
  return `<div class="fp-goal" data-goal="${esc(goal.id)}"><button type="button" class="fp-fold" data-fp="reopen" title="Open this goal again.">${fold}</button>${cards}${next ? `<div class="fp-next">Next: ${esc(next.label)}</div>` : ""}</div>`;
}

/** 05f 30.12: the square attacked, or the centre of an area, on a creature you can't see. */
function squareCard({ kind, guess }) {
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${title}</span>${body}</div>`;
  if (kind === "hear") return card("Hearing", '<div class="fp-warn">Apply to cast it at what you hear.</div>');
  const [fp, title, hint] = kind === "area" ? ["aoe-spot", "Area centre", "column, row. Click the map to move it."]
    : ["guess", "Square to attack", "column, row. Drawn dashed. Click any lit square to change it."];
  return card(title, `<div class="fp-opt fp-on"><span class="fp-l1" data-fp="${fp}">${esc(guess)}</span><small class="fp-l2">${hint}</small></div>`);
}

/** 05 23.1: after the last pick, Now or Ready; Ready asks for the trigger. */
function whenCard(goal, summary, state, choosing, row) {
  if (!summary?.canReady || !state || state.proposal || choosing || !whenOpen(state.area)) return "";
  if (goal.id === "attack" && !state.pick?.use) return "";
  const rows = state.choice ? level3(goal.id, state.choice, summary) : [];
  if (rows.length && !state.pick?.card) return "";
  const picked = rows.find(r => r.name === state.pick?.card) ?? null;
  if (!readyAllowed(goal.id, picked)) return "";
  const ready = state.when === "ready";
  const warn = ready && summary.spells.some(x => x.name === picked?.name) ? readyWarnings(picked.name, summary) : [];
  let out = `<div class="fp-card"><span class="fp-pill">When</span>${whenRows().map(w => row("when", `data-when="${w.id}"`, w, w.id === (state.when ?? "now"))).join("")}`
    + `${warn.map(w => `<div class="fp-warn">${esc(w)}</div>`).join("")}</div>`;
  if (ready) {
    const type = state.trigger?.type;
    out += `<div class="fp-card"><span class="fp-pill">Trigger</span>`
      + row("trigger", 'data-trigger="reach"', { label: "An enemy enters my reach", line2: "Flight Plan stops it there" }, type === "reach")
      + row("trigger", 'data-trigger="text"', { label: "Something else" }, type === "text")
      + (type === "text" ? `<input type="text" data-fp="triggertext" maxlength="120" value="${esc(state.trigger.text)}" placeholder="e.g. the door opens">` : "")
      + `</div>`;
  }
  return out;
}

/** The step the goal waits for now (05 22.7). */
function nextStep(steps, state) {
  const find = id => steps.find(x => x.id === id || x.id === `${id}s` || `${x.id}s` === id);
  const open = state?.area?.step ?? state?.hinder?.step ?? state?.assist?.step ?? state?.explore?.step
    ?? (state?.sight ? (state.pick?.target ? "range" : "targets") : null)
    ?? (state?.id === "attack" || state?.id === "baAttack" ? attackStep(state) : null);
  return (open && find(open)) || (state?.choice && ["way", "how", "spell"].includes(steps[0]?.id) ? steps[1] : steps[0]) || null;
}

/** 0.70.0: Attack's open step in the bar's order: With, then Target (none on a Ready attack: the trigger picks it), then Where. */
function attackStep(state) {
  if (!state.pick?.use) return "with";
  return !state.pick?.target && state.when !== "ready" ? "who" : "where";
}

/** The Targets step of a Single or Multiple target spell (05d 20.3, B72): creatures you can target, nearest first. */
function sightCard(info, row) {
  const aim = r => `<button type="button" class="fp-ctarget" data-fp="ctarget" data-token="${esc(r.id)}" title="Target ${esc(r.name ?? r.label)} (shift-click adds)" aria-label="Target ${esc(r.name ?? r.label)}"><i class="fa-solid fa-crosshairs"></i></button>`
    + (info.multiple ? `<button type="button" class="fp-ctick" data-fp="ctick" data-token="${esc(r.id)}" data-max="${info.max ?? ""}" aria-pressed="${info.ticked?.includes(r.id) ?? false}" title="Tick to target"><i class="fa-${info.ticked?.includes(r.id) ? "solid fa-square-check" : "regular fa-square"}"></i></button>` : "");
  const body = info.rows.map(r => `<div class="fp-sightrow">${row("sight", `data-token="${esc(r.id)}"`, r, r.id === info.picked)}${aim(r)}</div>`).join("")
    || '<div class="fp-warn">No creature you can target from here.</div>';
  return `<div class="fp-card"><span class="fp-pill">Targets</span>${body}</div>`;
}

/** The AoE steps (05b 18.2): finished steps fold into one line each; the open step is one card. */
function aoeCard(info, row) {
  const a = info.picks;
  const named = ids => ids.map(id => (id === "caster" ? "you" : info.creatures.find(c => c.id === id)?.name ?? "?")).join(", ");
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const done = [];
  if (a.must !== null) done.push(a.must.length ? `Enemy that must be hit: ${named(a.must)}` : "Any enemy");
  if (a.you !== null) done.push(`You: ${a.you === "safe" ? "Out of enemy reach" : "In reach is fine"}`);
  if (info.ids.includes("allies") && a.allies !== null) done.push(`Allies: ${info.allyRows.find(r => r.id === a.allies)?.label}${a.allies === "pick" && a.avoid.length ? ` (${named(a.avoid)})` : ""}${a.safe.length ? ` · Careful Spell: ${named(a.safe)}` : ""}`);
  const pickRows = (fp, side, picked) => info.creatures.filter(c => c.side === side).map(c => row(fp, `data-token="${esc(c.id)}"`, { name: c.name }, picked.includes(c.id))).join("");
  const ok = '<button type="button" class="fp-primary" data-fp="aoeok">Done</button>';
  let title = "Spots, best first", body = "";
  if (info.step === "mustHit") {
    title = "Which enemy must be hit?";
    body = pickRows("aoemust", "enemy", a.mustSel) + (a.mustSel.length ? ok : "") + '<button type="button" class="fp-opt" data-fp="aoeskip">Any enemy</button>';
  } else if (info.step === "you") {
    title = "You";
    body = [["safe", "Out of enemy reach"], ["any", "In reach is fine (max damage)"]].map(([id, label]) => row("aoeyou", `data-you="${id}"`, { label }, false)).join("");
  } else if (info.step === "allies" && a.picking) {
    title = a.picking === "careful" ? "Careful Spell: allies to protect" : "Pick allies to avoid";
    body = pickRows("aoeally", "ally", a.allySel) + ok;
  } else if (info.step === "allies") {
    title = "Allies";
    body = info.allyRows.map(r => row("aoeallies", `data-mode="${r.id}"`, r, r.id === "careful" && a.safe.length > 0)).join("");
  } else {
    body = info.spots.map((s, i) => row("aoespot", `data-spot="${i}"`, {
      label: `Spot ${i + 1}: ${count(s.enemies.length, "enemy", "enemies")}`,
      line2: [s.allies.length ? `hits ${named(s.allies)}` : "no ally", s.moved ? `move ${s.moved} ft` : "stay here"].join(" · ")
    }, a.spot === i)).join("") || '<div class="fp-warn">No spot fits. Press the line at the top to start over.</div>';
  }
  return `${done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("")}<div class="fp-card fp-aoe"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
}

/** The Grapple and Shove steps (05b 18.3): finished steps fold into one line each; the open step is one card. */
function hinderCard(info, row) {
  const done = [];
  if (info.who) done.push(`Who: ${info.whoName}`);
  if (info.after) done.push(`And after: ${info.afterRows.find(r => r.id === info.after)?.label}`);
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
  let body = "";
  if (info.step === "who") {
    body = card("Who", info.rows.map(r => row("hwho", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">No enemy you can reach.</div>');
  } else if (info.step === "after") {
    body = card("And after", info.afterRows.map(r => row("hafter", `data-after="${r.id}"`, r, false)).join(""));
  } else if (info.step === "spots") {
    body = card("Spots, best first", info.spots.map((s, i) => row("hspot",
      `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"${s.side ? ` data-side="${s.side.dx},${s.side.dy}"` : ""}`,
      { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("") || '<div class="fp-warn">No spot within your movement.</div>');
  }
  return `${done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("")}${body}${info.note ? `<div class="fp-warn">${esc(info.note)}</div>` : ""}`;
}

/** The Help, Protect and Summon steps (05b 18.4): finished steps fold into one line each; the open step is one card. */
function assistCard(info, row) {
  const done = info.done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("");
  let body = "";
  if (info.step === "ally") body = info.rows.map(r => row("sally", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">No ally in the fight.</div>';
  else if (info.step === "enemy") body = info.rows.map(r => row("senemy", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">No enemy the ally can reach.</div>';
  else if (info.step === "spots") body = info.spots.map((s, i) => row("sspot", `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"`, { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("") || '<div class="fp-warn">No spot within reach.</div>';
  else return done;
  return `${done}<div class="fp-card"><span class="fp-pill">${esc(info.title)}</span>${body}</div>`;
}

/** The Get away and Stay safe steps (05b 18.5): spots best first, then the buttons that need no square. */
function awayCard(info, row) {
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
  const spots = info.choice && !info.actions.some(a => a.id === "escape")
    ? card(info.title, info.spots.map((s, i) => row("wspot", `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"`, { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("")
      || '<div class="fp-warn">No spot within your movement. Try Dash, or another way.</div>') : "";
  const acts = info.actions.length ? card(info.goal === "escape" ? "The check" : "Do it",
    info.actions.map(a => row("wact", `data-act="${a.id}" data-effect="${esc(a.effect ?? "")}" data-skill="${esc(a.skill ?? "")}"`, a, false)).join("")) : "";
  return `${spots}${acts}${info.note ? `<div class="fp-warn">${esc(info.note)}</div>` : ""}`;
}

/** Search, Study, Utilize and Influence (05b 18.6): who, then spots best first, then the roll or the question. */
function exploreCard(info, row) {
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
  const done = info.done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("");
  let body = "";
  if (info.step === "who") body = card("Who", info.rows.map(r => row("xwho", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">Nobody you can see.</div>');
  if (info.step === "spots") body = card(info.title, info.spots.map((s, i) => row("xspot", `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"`, { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("")
    || '<div class="fp-warn">No spot within your movement.</div>');
  const acts = info.actions.length ? card("The check", info.actions.map(a => row("xact", `data-act="${a.id}" data-skill="${esc(a.skill ?? "")}" data-target="${esc(a.target ?? "")}" data-how="${esc(a.how ?? "")}"`, a, false)).join("")) : "";
  return `${done}${body}${acts}${info.note ? `<div class="fp-warn">${esc(info.note)}</div>` : ""}`;
}

export const btn = (fp, icon, text, title = "", cls = "") =>
  `<button type="button" class="${cls}" data-fp="${fp}" title="${esc(title)}"${cls === "fp-off" ? " disabled" : ""}><i class="${icon}"></i> ${esc(text)}</button>`;
